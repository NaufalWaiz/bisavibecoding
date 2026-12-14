import { BILLING_CYCLES, type BillingCycle } from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";

export function BillingCyclePicker({
  value,
  onChange,
  className,
}: {
  value: BillingCycle;
  onChange: (cycle: BillingCycle) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Periode pembayaran"
      className={cn("inline-flex rounded-full border border-border bg-surface-sunken p-1", className)}
    >
      {(["annual", "monthly"] as const).map((cycle) => (
        <button
          key={cycle}
          type="button"
          aria-pressed={value === cycle}
          onClick={() => onChange(cycle)}
          className={cn(
            "min-h-10 rounded-full px-4 text-small font-semibold transition-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            value === cycle && "shadow-warm-xs",
            value === cycle && cycle === "annual" && "bg-brand-soft text-brand-stronger ring-1 ring-inset ring-brand-soft-border",
            value === cycle && cycle === "monthly" && "bg-card text-foreground",
            value !== cycle && "text-muted-foreground hover:text-foreground",
          )}
        >
          {BILLING_CYCLES[cycle].label}
        </button>
      ))}
    </div>
  );
}
