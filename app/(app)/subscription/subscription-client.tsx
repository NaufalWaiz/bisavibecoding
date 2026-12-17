"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CreditCard,
  Loader2,
  QrCode,
} from "lucide-react";
import { toast } from "sonner";
import { BillingCyclePicker } from "@/components/billing-cycle-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  BILLING_CYCLES,
  calculateCheckoutPricing,
  formatRupiah,
  getPlanQuotaLabel,
  getSubscriptionPlan,
  ORDER_EXPIRY_MINUTES,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
  type PaidPlanId,
} from "@/lib/subscription-plans";
import type {
  Plan,
  SubscriptionAccessStatus,
} from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { SubscriptionPlanCard } from "./subscription-plan-card";

export type SerializedSubscriptionSummary = {
  plan: Plan;
  subscribedPlan: PaidPlanId | null;
  billingCycle: BillingCycle | null;
  accessStatus: SubscriptionAccessStatus;
  isActive: boolean;
  startedAt: string | null;
  endsAt: string | null;
  quota: {
    used: number;
    limit: number | null;
    remaining: number | null;
    resetAt: string | null;
  };
};

function formatDateId(iso: string | null) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

export function SubscriptionClient({
  subscription,
}: {
  subscription: SerializedSubscriptionSummary;
}) {
  const router = useRouter();
  const [cycle, setCycle] = useState<BillingCycle>(
    subscription.billingCycle ?? "annual",
  );
  const [submittingPlan, setSubmittingPlan] = useState<PaidPlanId | null>(null);

  const activeWindow = useMemo(() => {
    if (
      !subscription.isActive ||
      !subscription.subscribedPlan ||
      !subscription.billingCycle ||
      !subscription.startedAt ||
      !subscription.endsAt
    ) {
      return null;
    }
    return {
      plan: subscription.subscribedPlan,
      billingCycle: subscription.billingCycle,
      startedAt: new Date(subscription.startedAt),
      endsAt: new Date(subscription.endsAt),
    };
  }, [subscription]);

  const activePlanMeta = subscription.isActive
    ? getSubscriptionPlan(subscription.plan)
    : null;
  const billing = BILLING_CYCLES[cycle];

  async function handleCheckout(planId: PaidPlanId) {
    setSubmittingPlan(planId);
    try {
      const response = await fetch("/api/payment/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planId, billingCycle: cycle }),
      });

      const data = (await response.json().catch(() => null)) as {
        orderId?: string;
        redirectUrl?: string;
        error?: string;
      } | null;

      if (!response.ok || !data?.orderId || !data?.redirectUrl) {
        toast.error(data?.error ?? "Gagal memulai pembayaran.");
        return;
      }

      const statusPath = `/subscription/status?order_id=${encodeURIComponent(data.orderId)}`;
      const popup = window.open(data.redirectUrl, "_blank", "noopener,noreferrer");
      if (!popup) {
        // Jika popup diblokir browser, arahkan tab langsung ke Snap (callbacks.finish akan kembali ke /subscription/status).
        window.location.href = data.redirectUrl;
        return;
      }
      router.push(statusPath);
    } catch {
      toast.error("Gagal menghubungi server pembayaran.");
    } finally {
      setSubmittingPlan(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <nav
        aria-label="Navigasi langganan"
        className="flex flex-wrap justify-between gap-x-4 gap-y-1"
      >
        <Link
          href="/projects"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg text-small font-semibold text-muted-foreground transition-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Kembali ke dashboard
        </Link>
        <Link
          href="/subscription/status"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg text-small font-semibold text-brand-stronger underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <CreditCard className="size-4" aria-hidden />
          Status pembayaran
        </Link>
      </nav>

      {/* Ringkasan status langganan & kuota PRD */}
      <section className="mt-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-tiny font-semibold uppercase tracking-wide text-muted-foreground">
              Status Langganan
            </p>
            <p className="mt-1 font-heading text-h3 font-bold text-foreground">
              {subscription.isActive && activePlanMeta
                ? `Paket ${activePlanMeta.name} (${BILLING_CYCLES[subscription.billingCycle!].label})`
                : subscription.accessStatus === "expired"
                  ? "Langganan kedaluwarsa"
                  : "Belum berlangganan"}
            </p>
            <p className="mt-1 text-tiny text-muted-foreground">
              {subscription.isActive
                ? `Aktif sejak ${formatDateId(subscription.startedAt)} hingga ${formatDateId(subscription.endsAt)}.`
                : subscription.accessStatus === "expired"
                  ? `Berakhir pada ${formatDateId(subscription.endsAt)}. Arsip PRD tetap dapat diakses.`
                  : "Aktifkan paket untuk mulai membuat PRD baru. Arsip PRD yang sudah ada tetap dapat diakses."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface-sunken/60 px-4 py-3 text-left sm:min-w-[230px] sm:text-right">
            <p className="text-tiny font-semibold text-muted-foreground">
              Kuota PRD siklus ini
            </p>
            <p className="mt-0.5 font-heading text-h3 font-bold tabular-nums text-foreground">
              {!subscription.isActive
                ? "0 / 0"
                : subscription.quota.limit === null
                  ? `${subscription.quota.used} / Tanpa batas`
                  : `${subscription.quota.used} / ${subscription.quota.limit}`}
            </p>
            {subscription.isActive && subscription.quota.resetAt ? (
              <p className="mt-0.5 text-tiny text-muted-foreground">
                Reset: {formatDateId(subscription.quota.resetAt)}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="mt-4 rounded-[2rem] bg-[radial-gradient(ellipse_at_40%_0%,#edf7de,transparent_62%),radial-gradient(ellipse_at_95%_45%,#e5f2eb,transparent_58%)] px-1 pb-6 pt-7 sm:px-5 sm:pb-8 sm:pt-9 lg:px-7">
        <header className="text-center">
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
            Paket berlangganan
          </h1>
          <p className="mx-auto mt-3 max-w-md text-small text-muted-foreground sm:text-base">
            Pilih periode pembayaran dan kuota PRD yang sesuai kebutuhanmu.
          </p>
          <BillingCyclePicker
            value={cycle}
            onChange={setCycle}
            className="mt-5 bg-white/90"
          />
        </header>

        <div className="mt-6 grid gap-4 md:grid-cols-3 lg:mt-9 lg:gap-5">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isCurrent =
              subscription.isActive &&
              plan.id === subscription.plan &&
              cycle === subscription.billingCycle;
            const pricing = calculateCheckoutPricing({
              targetPlan: plan.id,
              targetCycle: cycle,
              currentSubscription: activeWindow,
            });
            const quota = getPlanQuotaLabel(plan);
            const isBusy = submittingPlan === plan.id;

            const buttonLabel = isCurrent
              ? `Perpanjang ${plan.name}`
              : pricing.ok && pricing.orderType === "upgrade"
                ? `Upgrade ke ${plan.name}`
                : `Pilih ${plan.name}`;

            return (
              <SubscriptionPlanCard
                key={plan.id}
                plan={plan}
                cycle={cycle}
                isCurrent={isCurrent}
              >
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      variant={pricing.ok ? "default" : "outline"}
                      disabled={!pricing.ok}
                      className={cn(
                        "h-11 w-full rounded-full font-bold",
                        plan.id === "pro" &&
                          pricing.ok &&
                          "border-[#b6dc94] bg-[#cdecae] text-emerald-950 hover:bg-[#bfe597] hover:text-emerald-950",
                      )}
                    >
                      {buttonLabel}
                      <ArrowUpRight className="size-4" aria-hidden />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                    <DialogHeader className="pr-8">
                      <DialogTitle>Ringkasan pembayaran</DialogTitle>
                      <DialogDescription>
                        Pembayaran diproses melalui Midtrans Snap (QRIS).
                      </DialogDescription>
                    </DialogHeader>

                    <dl className="space-y-3 rounded-xl border border-border bg-surface-sunken/60 p-4">
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Paket</dt>
                        <dd className="text-right font-semibold">
                          {plan.name} · {quota}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Periode</dt>
                        <dd className="font-semibold">{billing.label}</dd>
                      </div>
                      {pricing.ok && pricing.discountAmount > 0 ? (
                        <>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Harga paket</dt>
                            <dd className="font-semibold tabular-nums">
                              {formatRupiah(pricing.baseAmount)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">
                              Potongan prorata sisa paket aktif
                            </dt>
                            <dd className="font-semibold tabular-nums text-emerald-700">
                              -{formatRupiah(pricing.discountAmount)}
                            </dd>
                          </div>
                        </>
                      ) : null}
                      <div className="flex justify-between gap-3 border-t border-border pt-3">
                        <dt className="font-semibold">Total bayar</dt>
                        <dd className="font-heading text-h3 font-bold tabular-nums">
                          {pricing.ok
                            ? formatRupiah(pricing.grossAmount)
                            : formatRupiah(plan.prices[cycle])}
                        </dd>
                      </div>
                    </dl>

                    <div>
                      <h3 className="font-semibold">Metode pembayaran</h3>
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-tiny font-medium text-foreground">
                        <QrCode className="size-3.5" aria-hidden />
                        QRIS (berlaku {ORDER_EXPIRY_MINUTES} menit)
                      </div>
                      <p className="mt-2 text-tiny text-muted-foreground">
                        {pricing.ok
                          ? "Checkout QRIS akan terbuka di tab baru dan halaman ini akan memantau status pembayaranmu."
                          : pricing.message}
                      </p>
                    </div>

                    <DialogFooter>
                      <Button
                        className="w-full"
                        disabled={!pricing.ok || submittingPlan !== null}
                        onClick={() => handleCheckout(plan.id)}
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="size-4 animate-spin" aria-hidden />
                            Membuat transaksi QRIS...
                          </>
                        ) : (
                          <>
                            Bayar dengan QRIS
                            <ArrowUpRight className="size-4" aria-hidden />
                          </>
                        )}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </SubscriptionPlanCard>
            );
          })}
        </div>
      </section>
    </div>
  );
}
