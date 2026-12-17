import { NextResponse } from "next/server";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { processMidtransWebhookNotification } from "@/lib/db/queries/orders";
import { verifyMidtransSignature } from "@/lib/midtrans";
import { deliverReceiptEmailOnce } from "@/lib/payment/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const webhookSchema = z
  .object({
    order_id: z.string().min(1),
    status_code: z.union([z.string(), z.number()]).transform(String),
    gross_amount: z.union([z.string(), z.number()]).transform(String),
    signature_key: z.string().min(1),
    transaction_status: z.string().min(1),
    fraud_status: z.string().nullable().optional(),
    payment_type: z.string().nullable().optional(),
    transaction_id: z.string().nullable().optional(),
  })
  .passthrough();

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload bukan JSON valid." }, { status: 400 });
  }

  const parsed = webhookSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload notifikasi Midtrans tidak lengkap." },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const signatureSecretKey = serverEnv.midtransSignatureKey();

  const signatureValid = verifyMidtransSignature({
    orderId: payload.order_id,
    statusCode: payload.status_code,
    grossAmount: payload.gross_amount,
    signatureKey: payload.signature_key,
    serverKey: signatureSecretKey,
  });

  if (!signatureValid) {
    console.warn(`[payment/webhook] signature tidak valid untuk order=${payload.order_id}`);
    return NextResponse.json({ error: "Signature tidak valid." }, { status: 401 });
  }

  try {
    const result = await processMidtransWebhookNotification({
      orderId: payload.order_id,
      grossAmountRaw: payload.gross_amount,
      transactionStatus: payload.transaction_status,
      fraudStatus: payload.fraud_status,
      paymentType: payload.payment_type,
      transactionId: payload.transaction_id,
      rawPayload: rawBody as Record<string, unknown>,
    });

    if (!result.ok) {
      const status = result.code === "ORDER_NOT_FOUND" ? 404 : 400;
      console.warn(
        `[payment/webhook] ditolak (${result.code}) untuk order=${payload.order_id}`,
      );
      return NextResponse.json(
        { error: result.message, code: result.code },
        { status },
      );
    }

    // Kirim tepat 1 email bukti pembayaran setelah pembayaran terverifikasi dan paket aktif.
    if (
      result.status === "paid" &&
      result.shouldSendReceipt &&
      result.subscription &&
      result.userEmail
    ) {
      await deliverReceiptEmailOnce({
        orderId: result.order.orderId,
        subscription: result.subscription,
        userEmail: result.userEmail,
      });
    }

    return NextResponse.json({
      received: true,
      orderId: result.order.orderId,
      status: result.status,
      alreadyActivated: result.alreadyActivated,
    });
  } catch (error) {
    console.error("[payment/webhook] gagal memproses notifikasi:", error);
    return NextResponse.json(
      { error: "Gagal memproses notifikasi pembayaran." },
      { status: 500 },
    );
  }
}
