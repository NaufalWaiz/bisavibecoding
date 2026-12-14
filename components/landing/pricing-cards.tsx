"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BillingCyclePicker } from "@/components/billing-cycle-picker";
import { PlanPrice } from "@/components/plan-price";
import {
  getPlanQuotaLabel,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
} from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";

export function PricingCards() {
  const [cycle, setCycle] = useState<BillingCycle>("annual");

  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <BillingCyclePicker value={cycle} onChange={setCycle} />
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const highlighted = plan.id === "pro";

          return (
            <article
              key={plan.id}
              className={cn(
                "flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs",
                highlighted && "border-lime-400 bg-lime-50",
              )}
            >
              <h3 className="text-xl font-extrabold text-slate-900">{plan.name}</h3>
              <p className="mt-2 text-sm text-slate-600 md:min-h-10">{plan.description}</p>
              <PlanPrice plan={plan} cycle={cycle} />
              <p className="mb-5 mt-5 border-t border-slate-200 pt-4 text-sm font-semibold text-slate-900">
                {getPlanQuotaLabel(plan)}
              </p>
              <Link
                href="/register"
                className={cn(
                  "mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-slate-900 outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-slate-900",
                  highlighted ? "bg-lime-300 hover:bg-lime-400" : "bg-slate-100 hover:bg-slate-200",
                )}
              >
                Pilih {plan.name}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </article>
          );
        })}
      </div>
    </div>
  );
}
