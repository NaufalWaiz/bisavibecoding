import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/db/queries/profiles";
import { getActiveSubscriptionWindow } from "@/lib/db/queries/subscriptions";
import { createPaymentOrder } from "@/lib/db/queries/orders";
import { serverEnv } from "@/lib/env";
import {
  BILLING_CYCLES,
  calculateCheckoutPricing,
  getSubscriptionPlan,
  ORDER_EXPIRY_MINUTES,
} from "@/lib/subscription-plans";
import {
  createSnapQrisTransaction,
  generateOrderId,
} from "@/lib/midtrans";
import { errorResponse, readJson } from "@/app/api/_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const checkoutSchema = z.object({
  plan: z.enum(["starter", "pro", "ultra"]),
  billingCycle: z.enum(["monthly", "annual"]),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return errorResponse("Belum login.", 401);
  }

  const parsed = await readJson(request, checkoutSchema);
  if (!parsed.ok) return parsed.response;

  const { plan: targetPlan, billingCycle: targetCycle } = parsed.data;
  const catalogPlan = getSubscriptionPlan(targetPlan);
  if (!catalogPlan) {
    return errorResponse("Paket tidak ditemukan.", 400);
  }

  const now = new Date();
  const profile = await ensureProfile(user.id, user.email ?? "");
  const activeSubscription = await getActiveSubscriptionWindow(user.id, now);

  const pricing = calculateCheckoutPricing({
    targetPlan,
    targetCycle,
    currentSubscription: activeSubscription,
    now,
  });

  if (!pricing.ok) {
    return NextResponse.json(
      { error: pricing.message, code: pricing.code },
      { status: 400 },
    );
  }

  const orderId = generateOrderId(now);
  const expiresAt = new Date(now.getTime() + ORDER_EXPIRY_MINUTES * 60 * 1000);
  const finishUrl = `${serverEnv.appUrl()}/subscription/status?order_id=${encodeURIComponent(orderId)}`;
  const cycleLabel = BILLING_CYCLES[targetCycle].label;

  try {
    const snap = await createSnapQrisTransaction({
      orderId,
      itemId: `${targetPlan}-${targetCycle}`,
      itemName: `bisavibecoding ${catalogPlan.name} (${cycleLabel})`,
      grossAmount: pricing.grossAmount,
      customerEmail: profile.email || user.email || "user@bisavibecoding.com",
      createdAt: now,
      expiryMinutes: ORDER_EXPIRY_MINUTES,
      finishUrl,
    });

    await createPaymentOrder({
      orderId,
      userId: user.id,
      plan: targetPlan,
      billingCycle: targetCycle,
      orderType: pricing.orderType,
      baseAmount: pricing.baseAmount,
      discountAmount: pricing.discountAmount,
      grossAmount: pricing.grossAmount,
      status: "pending",
      paymentMethod: "QRIS",
      snapToken: snap.token,
      snapRedirectUrl: snap.redirectUrl,
      expiresAt,
    });

    return NextResponse.json(
      {
        orderId,
        snapToken: snap.token,
        redirectUrl: snap.redirectUrl,
        expiresAt: expiresAt.toISOString(),
        plan: targetPlan,
        billingCycle: targetCycle,
        orderType: pricing.orderType,
        baseAmount: pricing.baseAmount,
        discountAmount: pricing.discountAmount,
        grossAmount: pricing.grossAmount,
        paymentMethod: "QRIS",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[payment/checkout] gagal membuat checkout Snap:", error);
    return errorResponse(
      "Gagal membuat sesi pembayaran Midtrans. Coba lagi sebentar lagi.",
      502,
    );
  }
}
