import { formatRupiah, type BillingCycle, type SubscriptionPlan } from "@/lib/subscription-plans";

export function PlanPrice({ plan, cycle }: { plan: SubscriptionPlan; cycle: BillingCycle }) {
  const isAnnual = cycle === "annual";
  const monthlyPrice = isAnnual ? plan.prices.annual / 12 : plan.prices.monthly;
  const annualSavings = plan.prices.monthly * 12 - plan.prices.annual;

  return (
    <div className="mt-5">
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="font-heading text-[clamp(2rem,3.5vw,2.75rem)] leading-tight font-extrabold tracking-tight tabular-nums text-foreground">
          {formatRupiah(monthlyPrice)}
        </span>
        <span className="text-small font-medium text-muted-foreground">/bulan</span>
      </p>
      {isAnnual && (
        <>
          <p className="mt-1.5 text-small text-muted-foreground">
            Ditagih <span className="font-semibold text-foreground">{formatRupiah(plan.prices.annual)}</span> per tahun
          </p>
          <p className="mt-3 inline-flex rounded-md bg-brand-soft px-2.5 py-1 text-tiny font-semibold text-brand-stronger">
            Hemat {formatRupiah(annualSavings)} setahun
          </p>
        </>
      )}
    </div>
  );
}
