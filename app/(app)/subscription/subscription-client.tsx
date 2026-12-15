"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, CreditCard, Landmark, QrCode, Wallet } from "lucide-react";
import { BillingCyclePicker } from "@/components/billing-cycle-picker";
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
import { SubscriptionPlanCard } from "./subscription-plan-card";

const paymentOptions = [
  { icon: QrCode, label: "QRIS" },
  { icon: Wallet, label: "E-wallet" },
  { icon: Landmark, label: "Virtual Account" },
] as const;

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
      <nav aria-label="Navigasi langganan" className="flex flex-wrap justify-between gap-x-4 gap-y-1">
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

      <section className="mt-3 rounded-[2rem] bg-[radial-gradient(ellipse_at_40%_0%,#edf7de,transparent_62%),radial-gradient(ellipse_at_95%_45%,#e5f2eb,transparent_58%)] px-1 pb-6 pt-7 sm:px-5 sm:pb-8 sm:pt-9 lg:px-7">
        <header className="text-center">
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
            Paket berlangganan
          </h1>
          <p className="mx-auto mt-3 max-w-md text-small text-muted-foreground sm:text-base">
            Pilih periode pembayaran dan kuota PRD yang sesuai kebutuhanmu.
          </p>
          <BillingCyclePicker value={cycle} onChange={setCycle} className="mt-5 bg-white/90" />
        </header>

        <div className="mt-6 grid gap-4 md:grid-cols-3 lg:mt-9 lg:gap-5">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const availableLink =
              plan.id === "starter" && cycle === "monthly" ? starterSandboxLink : undefined;
            const canSwitchToSandbox = plan.id === "starter" && cycle === "annual" && !!starterSandboxLink;
            const isCurrent = plan.id === currentPlan?.id;
            const price = plan.prices[cycle];
            const quota = getPlanQuotaLabel(plan);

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
                      variant={availableLink ? "default" : "outline"}
                      className={cn(
                        "h-11 w-full rounded-full font-bold",
                        plan.id === "pro" && "border-[#b6dc94] bg-[#cdecae] text-emerald-950 hover:bg-[#bfe597] hover:text-emerald-950",
                      )}
                    >
                      Pilih {plan.name}
                      <ArrowUpRight className="size-4" aria-hidden />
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
                      <div className="flex justify-between gap-3 border-t border-border pt-3">
                        <dt className="font-semibold">Total bayar</dt>
                        <dd className="font-heading text-h3 font-bold tabular-nums">{formatRupiah(price)}</dd>
                      </div>
                    </dl>

                    {availableLink && (
                      <div>
                        <h3 className="font-semibold">Metode di checkout Midtrans</h3>
                        <ul className="mt-2 flex flex-wrap gap-2 text-tiny text-muted-foreground">
                          {paymentOptions.map(({ icon: Icon, label }) => (
                            <li key={label} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5">
                              <Icon className="size-3.5" aria-hidden />
                              {label}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 text-tiny text-muted-foreground">
                          Pilih metode dari kanal yang aktif di Midtrans.
                        </p>
                      </div>
                    )}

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
                            Pilih metode di Midtrans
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
              </SubscriptionPlanCard>
            );
          })}
        </div>
      </section>
    </div>
  );
}
