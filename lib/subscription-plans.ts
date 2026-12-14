export const SUBSCRIPTION_PLANS = [
  {
    id: "starter",
    name: "Starter",
    description: "Untuk mengerjakan beberapa ide atau proyek pribadi setiap bulan.",
    prices: { monthly: 19_000, annual: 180_000 },
    monthlyPrdLimit: 5,
  },
  {
    id: "pro",
    name: "Pro",
    description: "Untuk merencanakan beberapa proyek sekaligus secara rutin.",
    prices: { monthly: 59_000, annual: 588_000 },
    monthlyPrdLimit: 20,
  },
  {
    id: "ultra",
    name: "Ultra",
    description: "Untuk tim dan builder dengan volume proyek yang tinggi.",
    prices: { monthly: 79_000, annual: 780_000 },
    monthlyPrdLimit: null,
  },
] as const;

export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export type BillingCycle = keyof SubscriptionPlan["prices"];

export const BILLING_CYCLES = {
  monthly: { label: "Bulanan", unit: "bulan" },
  annual: { label: "Tahunan", unit: "tahun" },
} as const satisfies Record<BillingCycle, { label: string; unit: string }>;

const rupiah = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

export function formatRupiah(amount: number) {
  return `Rp${rupiah.format(amount)}`;
}

export function getPlanQuotaLabel(plan: SubscriptionPlan) {
  return plan.monthlyPrdLimit === null
    ? "PRD tanpa batas"
    : `${plan.monthlyPrdLimit} PRD per bulan`;
}
