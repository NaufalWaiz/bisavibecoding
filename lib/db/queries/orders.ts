import "server-only";

import { and, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  paymentOrders,
  profiles,
  subscriptions,
  type NewPaymentOrder,
  type PaymentOrder,
  type PaymentOrderStatus,
  type Subscription,
} from "@/lib/db/schema";
import { calculateSubscriptionEndDate } from "@/lib/subscription-plans";
import {
  formatPaymentMethodLabel,
  mapMidtransStatus,
  parseMidtransGrossAmount,
} from "@/lib/midtrans/utils";

export async function createPaymentOrder(
  input: NewPaymentOrder,
): Promise<PaymentOrder> {
  const [row] = await db.insert(paymentOrders).values(input).returning();
  return row;
}

/**
 * Jika order masih `pending` namun melewati `expiresAt`, tandai sebagai `expired`.
 */
async function syncExpiredOrderIfNeeded(
  order: PaymentOrder,
  now: Date,
): Promise<PaymentOrder> {
  if (order.status !== "pending" || order.expiresAt.getTime() > now.getTime()) {
    return order;
  }

  const [updated] = await db
    .update(paymentOrders)
    .set({
      status: "expired",
      updatedAt: now,
    })
    .where(
      and(
        eq(paymentOrders.id, order.id),
        eq(paymentOrders.status, "pending"),
      ),
    )
    .returning();

  return updated ?? { ...order, status: "expired" };
}

export async function getOrderForOwner(
  orderId: string,
  userId: string,
  now: Date = new Date(),
): Promise<PaymentOrder | null> {
  const [row] = await db
    .select()
    .from(paymentOrders)
    .where(
      and(eq(paymentOrders.orderId, orderId), eq(paymentOrders.userId, userId)),
    )
    .limit(1);

  if (!row) return null;
  return syncExpiredOrderIfNeeded(row, now);
}

export async function getLatestOrderForOwner(
  userId: string,
  now: Date = new Date(),
): Promise<PaymentOrder | null> {
  const [row] = await db
    .select()
    .from(paymentOrders)
    .where(eq(paymentOrders.userId, userId))
    .orderBy(desc(paymentOrders.createdAt))
    .limit(1);

  if (!row) return null;
  return syncExpiredOrderIfNeeded(row, now);
}

export type WebhookNotificationInput = {
  orderId: string;
  grossAmountRaw: string | number;
  transactionStatus: string;
  fraudStatus?: string | null;
  paymentType?: string | null;
  transactionId?: string | null;
  rawPayload: Record<string, unknown>;
  now?: Date;
};

export type WebhookProcessingResult =
  | { ok: false; code: "ORDER_NOT_FOUND" | "AMOUNT_MISMATCH"; message: string }
  | {
      ok: true;
      status: PaymentOrderStatus;
      alreadyActivated: boolean;
      shouldSendReceipt: boolean;
      order: PaymentOrder;
      subscription: Subscription | null;
      userEmail: string | null;
    };

/**
 * Proses notifikasi webhook Midtrans secara transaksional & idempotent:
 * - Row lock (`FOR UPDATE`) pada order + advisory lock pada user saat aktivasi.
 * - Cocokkan `order_id` dan `gross_amount` dengan data order di DB.
 * - Order yang sudah `paid` / `activated_at != null` tidak akan diaktifkan ulang
 *   atau menambah masa aktif dua kali.
 */
export async function processMidtransWebhookNotification(
  input: WebhookNotificationInput,
): Promise<WebhookProcessingResult> {
  const now = input.now ?? new Date();
  const parsedAmount = parseMidtransGrossAmount(input.grossAmountRaw);
  const mappedStatus = mapMidtransStatus(
    input.transactionStatus,
    input.fraudStatus,
  );
  const paymentMethod = formatPaymentMethodLabel(input.paymentType);

  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.orderId, input.orderId))
      .for("update");

    if (!order) {
      return {
        ok: false,
        code: "ORDER_NOT_FOUND",
        message: "Order tidak ditemukan.",
      };
    }

    if (parsedAmount === null || parsedAmount !== order.grossAmount) {
      return {
        ok: false,
        code: "AMOUNT_MISMATCH",
        message: "Nominal transaksi tidak cocok dengan order.",
      };
    }

    const [profile] = await tx
      .select({ email: profiles.email })
      .from(profiles)
      .where(eq(profiles.id, order.userId))
      .limit(1);

    // Idempotency: jika order sudah dibayar & diaktifkan, jangan ubah status atau perpanjang lagi.
    if (order.status === "paid" && order.activatedAt !== null) {
      const [existingSub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, order.userId))
        .limit(1);

      return {
        ok: true,
        status: "paid",
        alreadyActivated: true,
        shouldSendReceipt: order.receiptSentAt === null,
        order,
        subscription: existingSub ?? null,
        userEmail: profile?.email ?? null,
      };
    }

    if (mappedStatus === "paid") {
      // Serialisasi aktivasi langganan per user agar tidak terjadi race condition.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`sub:${order.userId}`}))`,
      );

      const [existingSub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, order.userId))
        .limit(1);

      const isActiveSamePlanRenewal =
        order.orderType === "renewal" &&
        existingSub !== undefined &&
        existingSub.status === "active" &&
        existingSub.endsAt.getTime() > now.getTime() &&
        existingSub.plan === order.plan &&
        existingSub.billingCycle === order.billingCycle;

      const startedAt = isActiveSamePlanRenewal ? existingSub.startedAt : now;
      const endsAt = isActiveSamePlanRenewal
        ? calculateSubscriptionEndDate(existingSub.endsAt, order.billingCycle)
        : calculateSubscriptionEndDate(now, order.billingCycle);

      const [savedSub] = await tx
        .insert(subscriptions)
        .values({
          userId: order.userId,
          plan: order.plan,
          billingCycle: order.billingCycle,
          status: "active",
          startedAt,
          endsAt,
          lastOrderId: order.orderId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: subscriptions.userId,
          set: {
            plan: order.plan,
            billingCycle: order.billingCycle,
            status: "active",
            startedAt,
            endsAt,
            lastOrderId: order.orderId,
            updatedAt: now,
          },
        })
        .returning();

      await tx
        .update(profiles)
        .set({ plan: order.plan })
        .where(eq(profiles.id, order.userId));

      const [updatedOrder] = await tx
        .update(paymentOrders)
        .set({
          status: "paid",
          paymentMethod,
          midtransTransactionId:
            input.transactionId ?? order.midtransTransactionId,
          midtransTransactionStatus: input.transactionStatus,
          paidAt: order.paidAt ?? now,
          activatedAt: now,
          rawNotification: input.rawPayload,
          updatedAt: now,
        })
        .where(eq(paymentOrders.id, order.id))
        .returning();

      return {
        ok: true,
        status: "paid",
        alreadyActivated: false,
        shouldSendReceipt: updatedOrder.receiptSentAt === null,
        order: updatedOrder,
        subscription: savedSub,
        userEmail: profile?.email ?? null,
      };
    }

    // Jangan turunkan status terminal (`failed` / `expired`) kembali menjadi `pending`.
    const nextStatus: PaymentOrderStatus =
      mappedStatus === "pending" &&
      (order.status === "failed" || order.status === "expired")
        ? order.status
        : mappedStatus;

    const [updatedOrder] = await tx
      .update(paymentOrders)
      .set({
        status: nextStatus,
        paymentMethod,
        midtransTransactionId:
          input.transactionId ?? order.midtransTransactionId,
        midtransTransactionStatus: input.transactionStatus,
        rawNotification: input.rawPayload,
        updatedAt: now,
      })
      .where(eq(paymentOrders.id, order.id))
      .returning();

    return {
      ok: true,
      status: nextStatus,
      alreadyActivated: false,
      shouldSendReceipt: false,
      order: updatedOrder,
      subscription: null,
      userEmail: profile?.email ?? null,
    };
  });
}

/**
 * Klaim hak kirim email bukti pembayaran secara atomic (tepat 1 email per order).
 * Mengembalikan baris order hanya jika pemanggil ini yang memenangkan klaim.
 */
export async function claimOrderReceiptEmail(
  orderId: string,
  now: Date = new Date(),
): Promise<PaymentOrder | null> {
  const staleClaimBefore = new Date(now.getTime() - 5 * 60 * 1000);

  const [claimed] = await db
    .update(paymentOrders)
    .set({
      receiptClaimedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(paymentOrders.orderId, orderId),
        eq(paymentOrders.status, "paid"),
        isNotNull(paymentOrders.activatedAt),
        isNull(paymentOrders.receiptSentAt),
        or(
          isNull(paymentOrders.receiptClaimedAt),
          lt(paymentOrders.receiptClaimedAt, staleClaimBefore),
        ),
      ),
    )
    .returning();

  return claimed ?? null;
}

export async function markOrderReceiptSent(
  orderId: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(paymentOrders)
    .set({
      receiptSentAt: now,
      updatedAt: now,
    })
    .where(eq(paymentOrders.orderId, orderId));
}

export async function releaseOrderReceiptClaim(orderId: string): Promise<void> {
  await db
    .update(paymentOrders)
    .set({
      receiptClaimedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(paymentOrders.orderId, orderId),
        isNull(paymentOrders.receiptSentAt),
      ),
    );
}
