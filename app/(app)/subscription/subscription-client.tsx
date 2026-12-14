"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, CreditCard, QrCode } from "lucide-react";
import { BillingCyclePicker } from "@/components/billing-cycle-picker";
import { PlanPrice } from "@/components/plan-price";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  BILLING_CYCLES,
  formatRupiah,
  getPlanQuotaLabel,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
} from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";

export function SubscriptionClient({
  profilePlan,
  starterSandboxLink,
}: {
  profilePlan?: string;
  starterSandboxLink?: string;
}) {
  const router = useRouter();
  const [cycle, setCycle] = useState<BillingCycle>("annual");
  const currentPlan = SUBSCRIPTION_PLANS.find((plan) => plan.id === profilePlan);
  const billing = BILLING_CYCLES[cycle];

  return (
    <div className="mx-auto max-w-6xl">
      <Link
        href="/projects"
        className="inline-flex min-h-9 items-center gap-2 rounded-lg text-small font-semibold text-muted-foreground transition-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Kembali ke dashboard
      </Link>

      <header className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-h1 text-foreground">Paket berlangganan</h1>
          <p className="mt-2 text-small text-muted-foreground">
            Pilih periode pembayaran dan kuota PRD yang sesuai kebutuhanmu.
          </p>
        </div>
        <BillingCyclePicker value={cycle} onChange={setCycle} />
      </header>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const availableLink =
            plan.id === "starter" && cycle === "monthly" ? starterSandboxLink : undefined;
          const canSwitchToSandbox = plan.id === "starter" && cycle === "annual" && !!starterSandboxLink;
          const isCurrent = plan.id === currentPlan?.id;
          const price = plan.prices[cycle];
          const quota = getPlanQuotaLabel(plan);

          return (
            <article
              key={plan.id}
              className={cn(
                "flex flex-col rounded-2xl border border-border/80 bg-card p-5 sm:p-6",
                plan.id === "pro" && "border-brand-soft-border bg-brand-soft/20",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-h2 text-foreground">{plan.name}</h2>
                {isCurrent && (
                  <span className="rounded-full bg-surface-sunken px-2.5 py-1 text-tiny font-medium text-muted-foreground">
                    Paket di profil
                  </span>
                )}
              </div>
              <p className="mt-2 text-small text-muted-foreground md:min-h-14">{plan.description}</p>

              <PlanPrice plan={plan} cycle={cycle} />

              <p className="mb-5 mt-5 border-t border-border/70 pt-4 text-small font-semibold">{quota}</p>

              <Dialog>
                <DialogTrigger asChild>
                  <Button variant={availableLink ? "default" : "outline"} className="mt-auto w-full">
                    Pilih {plan.name}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                  <DialogHeader className="pr-8">
                    <DialogTitle>Ringkasan pembayaran</DialogTitle>
                    <DialogDescription>
                      Pembayaran uji dilakukan melalui Midtrans Sandbox.
                    </DialogDescription>
                  </DialogHeader>

                  <dl className="space-y-3 rounded-xl border border-border bg-surface-sunken/60 p-4">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Paket</dt>
                      <dd className="text-right font-semibold">{plan.name} · {quota}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Periode</dt>
                      <dd className="font-semibold">{billing.label}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Metode</dt>
                      <dd className="inline-flex items-center gap-1.5 font-semibold">
                        <QrCode className="size-4" aria-hidden />
                        QRIS
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 border-t border-border pt-3">
                      <dt className="font-semibold">Total bayar</dt>
                      <dd className="font-heading text-h3 font-bold tabular-nums">{formatRupiah(price)}</dd>
                    </div>
                  </dl>

                  <p className="text-tiny text-muted-foreground">
                    {availableLink
                      ? "Checkout terbuka di tab baru. Ikuti batas waktu pembayaran yang ditampilkan Midtrans."
                      : "Link Sandbox belum tersedia untuk kombinasi paket dan periode ini."}
                  </p>

                  <DialogFooter>
                    {availableLink ? (
                      <Button asChild className="w-full">
                        <a
                          href={availableLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(event) => {
                            if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                              router.push("/subscription/status");
                            }
                          }}
                        >
                          Lanjut ke pembayaran
                          <ArrowUpRight className="size-4" aria-hidden />
                        </a>
                      </Button>
                    ) : canSwitchToSandbox ? (
                      <DialogClose asChild>
                        <Button variant="outline" className="w-full" onClick={() => setCycle("monthly")}>
                          Lihat Starter bulanan untuk uji bayar
                        </Button>
                      </DialogClose>
                    ) : (
                      <Button disabled className="w-full">Lanjut ke pembayaran</Button>
                    )}
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </article>
          );
        })}
      </div>

      <Link
        href="/subscription/status"
        className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg text-small font-semibold text-brand-stronger underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <CreditCard className="size-4" aria-hidden />
        Status pembayaran
      </Link>
    </div>
  );
}
