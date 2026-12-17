import "server-only";

import { serverEnv } from "@/lib/env";
import {
  claimOrderReceiptEmail,
  markOrderReceiptSent,
  processMidtransWebhookNotification,
  releaseOrderReceiptClaim,
} from "@/lib/db/queries/orders";
import type { PaymentOrder, Subscription } from "@/lib/db/schema";
import { BILLING_CYCLES, getSubscriptionPlan } from "@/lib/subscription-plans";
import { getMidtransTransactionStatus } from "@/lib/midtrans";
import { sendPaymentReceiptEmail } from "@/lib/email";

/**
 * Kirim tepat 1 email bukti pembayaran per order yang sudah terverifikasi & aktif.
 * Menggunakan atomic DB claim agar webhook paralel atau status-sync tidak mengirim dua kali.
 */
export async function deliverReceiptEmailOnce(input: {
  orderId: string;
  subscription: Subscription;
  userEmail: string;
}): Promise<void> {
  const claimed = await claimOrderReceiptEmail(input.orderId);
  if (!claimed) return;

  const planMeta = getSubscriptionPlan(claimed.plan);
  const cycleMeta = BILLING_CYCLES[claimed.billingCycle];

  const emailResult = await sendPaymentReceiptEmail({
    to: input.userEmail,
    orderId: claimed.orderId,
    planName: planMeta?.name ?? claimed.plan,
    billingCycleLabel: cycleMeta.label,
    grossAmount: claimed.grossAmount,
    baseAmount: claimed.baseAmount,
    discountAmount: claimed.discountAmount,
    paymentMethod: claimed.paymentMethod,
    startedAt: input.subscription.startedAt,
    endsAt: input.subscription.endsAt,
    subscriptionUrl: `${serverEnv.appUrl()}/subscription`,
  });

  if (emailResult.ok) {
    await markOrderReceiptSent(claimed.orderId);
  } else {
    await releaseOrderReceiptClaim(claimed.orderId);
  }
}

/**
 * Fallback server-to-server ke Midtrans Status API saat order masih `pending`.
 * Memakai proses transaksional & idempotent yang sama persis dengan webhook.
 */
export async function syncPendingOrderWithMidtrans(
  order: PaymentOrder,
): Promise<PaymentOrder> {
  if (order.status !== "pending") {
    return order;
  }

  const remote = await getMidtransTransactionStatus(order.orderId);
  if (!remote || remote.orderId !== order.orderId) {
    return order;
  }

  const result = await processMidtransWebhookNotification({
    orderId: remote.orderId,
    grossAmountRaw: remote.grossAmount,
    transactionStatus: remote.transactionStatus,
    fraudStatus: remote.fraudStatus,
    paymentType: remote.paymentType,
    transactionId: remote.transactionId,
    rawPayload: remote.raw,
  });

  if (!result.ok) {
    return order;
  }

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

  return result.order;
}
