import type { ReactNode } from "react";
import { CircleCheck, Layers, Sparkles, Zap } from "lucide-react";
import { PlanPrice } from "@/components/plan-price";
import { getPlanQuotaLabel, type BillingCycle, type SubscriptionPlan } from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";

const planIcons = { starter: Zap, pro: Layers, ultra: Sparkles };

export function SubscriptionPlanCard({
  plan,
  cycle,
  isCurrent,
  children,
}: {
  plan: SubscriptionPlan;
  cycle: BillingCycle;
  isCurrent?: boolean;
  children: ReactNode;
}) {
  const featured = plan.id === "pro";
  const PlanIcon = planIcons[plan.id];

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col rounded-[1.75rem] border px-5 pb-5 pt-6 text-foreground sm:px-6 sm:pb-6 lg:px-7",
        featured
          ? "border-[#c6e3b1] bg-linear-to-br from-[#eff9d9] via-[#f6fbeb] to-[#fafffc] shadow-[0_16px_36px_-22px_#588445] lg:-translate-y-2"
          : "border-border/80 bg-white shadow-[0_12px_30px_-24px_#334155]",
      )}
    >
      <div className="flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-xl",
            featured ? "bg-[#d9efb8] text-emerald-950" : "bg-surface-sunken text-brand-stronger",
          )}
        >
          <PlanIcon className="size-4" aria-hidden />
        </span>
        <h2 className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl">{plan.name}</h2>
        {isCurrent && (
          <span className="rounded-full bg-white px-2.5 py-1 text-tiny font-semibold text-brand-stronger ring-1 ring-inset ring-brand-soft-border">
            Paket di profil
          </span>
        )}
      </div>

      <p className="mt-2 text-small leading-relaxed text-muted-foreground md:min-h-14">
        {plan.description}
      </p>

      <PlanPrice plan={plan} cycle={cycle} />

      <div
        className={cn(
          "mt-5 flex items-center gap-2.5 border-t pt-4",
          featured ? "border-[#d6e8c9]" : "border-border/75",
        )}
      >
        <CircleCheck className="size-4.5 shrink-0 text-brand-stronger" aria-hidden />
        <p className="text-small font-semibold">{getPlanQuotaLabel(plan)}</p>
      </div>

      <div className="mt-auto pt-5">{children}</div>
    </article>
  );
}
