import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/supabase/server";
import {
  getLatestOrderForOwner,
  getOrderForOwner,
} from "@/lib/db/queries/orders";
import { syncPendingOrderWithMidtrans } from "@/lib/payment/sync";
import { errorResponse } from "@/app/api/_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return errorResponse("Belum login.", 401);
  }

  const orderId = request.nextUrl.searchParams.get("order_id")?.trim() || null;

  const foundOrder = orderId
    ? await getOrderForOwner(orderId, user.id)
    : await getLatestOrderForOwner(user.id);

  if (!foundOrder) {
    return errorResponse("Order tidak ditemukan.", 404);
  }

  const order = await syncPendingOrderWithMidtrans(foundOrder);

  return NextResponse.json(
    {
      orderId: order.orderId,
      status: order.status,
      plan: order.plan,
      billingCycle: order.billingCycle,
      orderType: order.orderType,
      baseAmount: order.baseAmount,
      discountAmount: order.discountAmount,
      grossAmount: order.grossAmount,
      paymentMethod: order.paymentMethod,
      expiresAt: order.expiresAt.toISOString(),
      paidAt: order.paidAt ? order.paidAt.toISOString() : null,
      redirectUrl: order.status === "pending" ? order.snapRedirectUrl : null,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
