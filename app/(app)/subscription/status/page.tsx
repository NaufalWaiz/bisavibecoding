import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import {
  getLatestOrderForOwner,
  getOrderForOwner,
} from "@/lib/db/queries/orders";
import { syncPendingOrderWithMidtrans } from "@/lib/payment/sync";
import { PaymentStatus, type SerializedOrderStatus } from "./payment-status";

export const metadata = {
  title: "Status pembayaran — bisavibecoding",
};

export default async function PaymentStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ order_id?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const orderId = params.order_id?.trim() || null;

  const foundOrder = orderId
    ? await getOrderForOwner(orderId, user.id)
    : await getLatestOrderForOwner(user.id);

  const order = foundOrder
    ? await syncPendingOrderWithMidtrans(foundOrder)
    : null;

  const initialOrder: SerializedOrderStatus | null = order
    ? {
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
      }
    : null;

  return (
    <PaymentStatus
      initialOrder={initialOrder}
      requestedOrderId={orderId}
    />
  );
}
