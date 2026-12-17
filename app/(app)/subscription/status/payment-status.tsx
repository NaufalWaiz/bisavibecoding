"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  CircleCheck,
  CircleX,
  Clock,
  Hourglass,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BILLING_CYCLES,
  formatRupiah,
  getSubscriptionPlan,
  type BillingCycle,
  type PaidPlanId,
} from "@/lib/subscription-plans";
import type { PaymentOrderStatus, PaymentOrderType } from "@/lib/db/schema";

export type SerializedOrderStatus = {
  orderId: string;
  status: PaymentOrderStatus;
  plan: PaidPlanId;
  billingCycle: BillingCycle;
  orderType: PaymentOrderType;
  baseAmount: number;
  discountAmount: number;
  grossAmount: number;
  paymentMethod: string;
  expiresAt: string;
  paidAt: string | null;
  redirectUrl: string | null;
};

const statuses = {
  pending: {
    icon: Clock,
    title: "Menunggu konfirmasi pembayaran",
    description:
      "Selesaikan pembayaran QRIS sebelum batas waktu habis. Status akan diperbarui otomatis setelah pembayaran terverifikasi.",
  },
  paid: {
    icon: CircleCheck,
    title: "Pembayaran berhasil",
    description:
      "Pembayaranmu sudah dikonfirmasi dan paket langgananmu kini aktif. Bukti pembayaran dikirim ke email akunmu.",
  },
  failed: {
    icon: CircleX,
    title: "Pembayaran gagal",
    description:
      "Transaksi tidak berhasil diselesaikan. Kembali ke halaman paket untuk memulai checkout baru.",
  },
  expired: {
    icon: Hourglass,
    title: "Pembayaran kedaluwarsa",
    description:
      "Batas waktu 60 menit telah lewat. Buat transaksi QRIS baru di halaman paket untuk melanjutkan.",
  },
} as const;

function formatDateTimeWib(iso: string) {
  return (
    new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso)) + " WIB"
  );
}

export function PaymentStatus({
  initialOrder,
  requestedOrderId,
}: {
  initialOrder: SerializedOrderStatus | null;
  requestedOrderId: string | null;
}) {
  const [order, setOrder] = useState<SerializedOrderStatus | null>(initialOrder);
  const [refreshing, setRefreshing] = useState(false);

  const orderId = order?.orderId ?? requestedOrderId;
  const isPending = order?.status === "pending";

  async function refreshStatus() {
    if (!orderId) return;
    setRefreshing(true);
    try {
      const response = await fetch(
        `/api/payment/status?order_id=${encodeURIComponent(orderId)}`,
        { cache: "no-store" },
      );
      if (!response.ok) return;
      const updated = (await response.json()) as SerializedOrderStatus;
      setOrder(updated);
    } catch {
      // Abaikan error jaringan sementara; polling berikutnya akan mencoba lagi.
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!isPending || !orderId) return;

    const interval = setInterval(() => {
      void fetch(
        `/api/payment/status?order_id=${encodeURIComponent(orderId)}`,
        { cache: "no-store" },
      )
        .then((res) => (res.ok ? (res.json() as Promise<SerializedOrderStatus>) : null))
        .then((updated) => {
          if (updated) setOrder(updated);
        })
        .catch(() => undefined);
    }, 5000);

    return () => clearInterval(interval);
  }, [isPending, orderId]);

  if (!order) {
    return (
      <section className="mx-auto mt-8 max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8">
        <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-stronger">
          <Clock className="size-5" aria-hidden />
        </div>
        <h1 className="font-heading text-h2 text-foreground">
          Order tidak ditemukan
        </h1>
        <p className="mt-2 max-w-md text-small text-muted-foreground">
          {requestedOrderId
            ? "Transaksi dengan ID tersebut tidak ditemukan atau bukan milik akun ini."
            : "Belum ada transaksi pembayaran pada akun ini."}
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/subscription">
            <ArrowLeft className="size-4" aria-hidden />
            Kembali ke paket
          </Link>
        </Button>
      </section>
    );
  }

  const { icon: Icon, title, description } = statuses[order.status];
  const planMeta = getSubscriptionPlan(order.plan);
  const cycleMeta = BILLING_CYCLES[order.billingCycle];

  return (
    <section className="mx-auto mt-8 max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8">
      <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-stronger">
        <Icon className="size-5" aria-hidden />
      </div>
      <h1 className="font-heading text-h2 text-foreground">{title}</h1>
      <p className="mt-2 max-w-md text-small text-muted-foreground">
        {description}
      </p>

      <dl className="mt-6 space-y-2.5 rounded-xl border border-border bg-surface-sunken/60 p-4 text-small">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">ID Order</dt>
          <dd className="font-mono text-tiny font-semibold text-foreground">
            {order.orderId}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Paket</dt>
          <dd className="font-semibold text-foreground">
            {planMeta?.name ?? order.plan} ({cycleMeta.label})
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Metode</dt>
          <dd className="font-semibold text-foreground">
            {order.paymentMethod}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Total bayar</dt>
          <dd className="font-semibold tabular-nums text-foreground">
            {formatRupiah(order.grossAmount)}
          </dd>
        </div>
        {order.status === "pending" ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Batas bayar</dt>
            <dd className="text-right text-tiny font-semibold text-foreground">
              {formatDateTimeWib(order.expiresAt)}
            </dd>
          </div>
        ) : null}
        {order.paidAt ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Dibayar pada</dt>
            <dd className="text-right text-tiny font-semibold text-foreground">
              {formatDateTimeWib(order.paidAt)}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-6 flex flex-wrap gap-3">
        {order.status === "pending" && order.redirectUrl ? (
          <Button asChild>
            <a
              href={order.redirectUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Buka QRIS Midtrans
              <ArrowUpRight className="size-4" aria-hidden />
            </a>
          </Button>
        ) : null}

        {order.status === "pending" ? (
          <Button
            variant="outline"
            onClick={refreshStatus}
            disabled={refreshing}
          >
            <RefreshCw
              className={refreshing ? "size-4 animate-spin" : "size-4"}
              aria-hidden
            />
            Cek status
          </Button>
        ) : null}

        <Button asChild variant="outline">
          <Link href="/subscription">
            <ArrowLeft className="size-4" aria-hidden />
            Kembali ke paket
          </Link>
        </Button>
      </div>
    </section>
  );
}
