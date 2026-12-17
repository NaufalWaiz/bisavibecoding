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
export type PaidPlanId = SubscriptionPlan["id"];
export type BillingCycle = keyof SubscriptionPlan["prices"];

export const PAID_PLAN_IDS: readonly PaidPlanId[] = ["starter", "pro", "ultra"];

export const PLAN_RANK: Record<PaidPlanId, number> = {
  starter: 1,
  pro: 2,
  ultra: 3,
};

export const ORDER_EXPIRY_MINUTES = 60;
export const MIN_MIDTRANS_AMOUNT = 1_000;

export const BILLING_CYCLES = {
  monthly: { label: "Bulanan", unit: "bulan", months: 1 },
  annual: { label: "Tahunan", unit: "tahun", months: 12 },
} as const satisfies Record<
  BillingCycle,
  { label: string; unit: string; months: number }
>;

const rupiah = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

export function formatRupiah(amount: number) {
  return `Rp${rupiah.format(amount)}`;
}

export function getPlanQuotaLabel(plan: SubscriptionPlan) {
  return plan.monthlyPrdLimit === null
    ? "PRD tanpa batas"
    : `${plan.monthlyPrdLimit} PRD per bulan`;
}

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return (
    typeof value === "string" &&
    (PAID_PLAN_IDS as readonly string[]).includes(value)
  );
}

export function isBillingCycle(value: unknown): value is BillingCycle {
  return value === "monthly" || value === "annual";
}

export function getSubscriptionPlan(planId: string): SubscriptionPlan | null {
  return SUBSCRIPTION_PLANS.find((plan) => plan.id === planId) ?? null;
}

export function getPlanPrice(planId: PaidPlanId, cycle: BillingCycle): number {
  const plan = getSubscriptionPlan(planId);
  if (!plan) {
    throw new Error(`Paket tidak dikenal: ${planId}`);
  }
  return plan.prices[cycle];
}

export function getPlanMonthlyPrdLimit(planId: PaidPlanId): number | null {
  const plan = getSubscriptionPlan(planId);
  if (!plan) {
    throw new Error(`Paket tidak dikenal: ${planId}`);
  }
  return plan.monthlyPrdLimit;
}

/**
 * Tambah N bulan kalender dengan clamp hari akhir bulan (mis. 31 Jan + 1 bln -> 28/29 Feb).
 */
export function addCalendarMonths(base: Date, months: number): Date {
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const day = base.getUTCDate();

  const totalMonths = year * 12 + month + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds(),
    ),
  );
}

export function calculateSubscriptionEndDate(
  startedAt: Date,
  cycle: BillingCycle,
): Date {
  return addCalendarMonths(startedAt, BILLING_CYCLES[cycle].months);
}

/**
 * Hitung jendela siklus kuota bulanan yang sedang aktif.
 * Paket tahunan tetap memiliki siklus kuota bulanan sejak `startedAt`.
 */
export function calculateCurrentQuotaCycle(
  startedAt: Date,
  endsAt: Date,
  now: Date = new Date(),
): { cycleStart: Date; cycleEnd: Date } | null {
  if (now.getTime() >= endsAt.getTime()) {
    return null;
  }

  let offset = 0;
  let cycleStart = new Date(startedAt.getTime());
  let nextStart = addCalendarMonths(startedAt, 1);

  while (
    nextStart.getTime() <= now.getTime() &&
    nextStart.getTime() < endsAt.getTime()
  ) {
    offset += 1;
    cycleStart = nextStart;
    nextStart = addCalendarMonths(startedAt, offset + 1);
  }

  const cycleEnd =
    nextStart.getTime() < endsAt.getTime()
      ? nextStart
      : new Date(endsAt.getTime());

  return { cycleStart, cycleEnd };
}

export type ActiveSubscriptionWindow = {
  plan: PaidPlanId;
  billingCycle: BillingCycle;
  startedAt: Date;
  endsAt: Date;
};

export type CheckoutPricingResult =
  | {
      ok: true;
      orderType: "new" | "upgrade" | "renewal";
      baseAmount: number;
      discountAmount: number;
      grossAmount: number;
    }
  | {
      ok: false;
      code:
        | "DOWNGRADE_NOT_ALLOWED"
        | "CYCLE_DOWNGRADE_NOT_ALLOWED"
        | "AMOUNT_TOO_LOW";
      message: string;
    };

/**
 * Hitung nominal checkout di backend:
 * - Belum berlangganan / kedaluwarsa: harga katalog penuh (`new`).
 * - Paket & periode sama saat aktif: harga katalog penuh (`renewal`), masa aktif diperpanjang.
 * - Upgrade tier atau `monthly -> annual`: potong kredit prorata sisa waktu (`upgrade`).
 * - Downgrade tier atau `annual -> monthly` saat aktif: ditolak.
 */
export function calculateCheckoutPricing(input: {
  targetPlan: PaidPlanId;
  targetCycle: BillingCycle;
  currentSubscription: ActiveSubscriptionWindow | null;
  now?: Date;
}): CheckoutPricingResult {
  const now = input.now ?? new Date();
  const baseAmount = getPlanPrice(input.targetPlan, input.targetCycle);
  const active =
    input.currentSubscription &&
    input.currentSubscription.endsAt.getTime() > now.getTime()
      ? input.currentSubscription
      : null;

  if (!active) {
    return {
      ok: true,
      orderType: "new",
      baseAmount,
      discountAmount: 0,
      grossAmount: baseAmount,
    };
  }

  if (
    active.plan === input.targetPlan &&
    active.billingCycle === input.targetCycle
  ) {
    return {
      ok: true,
      orderType: "renewal",
      baseAmount,
      discountAmount: 0,
      grossAmount: baseAmount,
    };
  }

  if (PLAN_RANK[input.targetPlan] < PLAN_RANK[active.plan]) {
    return {
      ok: false,
      code: "DOWNGRADE_NOT_ALLOWED",
      message:
        "Tidak dapat berpindah ke paket lebih rendah saat paket aktif masih berjalan.",
    };
  }

  if (active.billingCycle === "annual" && input.targetCycle === "monthly") {
    return {
      ok: false,
      code: "CYCLE_DOWNGRADE_NOT_ALLOWED",
      message:
        "Paket tahunan yang masih aktif hanya dapat di-upgrade ke paket tahunan yang lebih tinggi.",
    };
  }

  const totalDurationMs = Math.max(
    1,
    active.endsAt.getTime() - active.startedAt.getTime(),
  );
  const remainingMs = Math.max(0, active.endsAt.getTime() - now.getTime());
  const remainingRatio = Math.min(1, remainingMs / totalDurationMs);
  const activePrice = getPlanPrice(active.plan, active.billingCycle);
  const discountAmount = Math.floor(activePrice * remainingRatio);
  const grossAmount = baseAmount - discountAmount;

  if (grossAmount < MIN_MIDTRANS_AMOUNT) {
    return {
      ok: false,
      code: "AMOUNT_TOO_LOW",
      message:
        "Selisih nominal upgrade terlalu kecil untuk diproses melalui QRIS. Coba pilih periode tahunan atau paket lebih tinggi.",
    };
  }

  return {
    ok: true,
    orderType: "upgrade",
    baseAmount,
    discountAmount,
    grossAmount,
  };
}
