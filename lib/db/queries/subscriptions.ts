import "server-only";

import { and, eq, gt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  prdQuotaUsages,
  subscriptions,
  type PaidPlan,
  type Plan,
  type Subscription,
  type SubscriptionAccessStatus,
  type SubscriptionBillingCycle,
} from "@/lib/db/schema";
import {
  calculateCurrentQuotaCycle,
  getPlanMonthlyPrdLimit,
} from "@/lib/subscription-plans";

export type UserQuotaSummary = {
  used: number;
  limit: number | null;
  remaining: number | null;
  resetAt: Date | null;
};

export type UserSubscriptionSummary = {
  /** Paket aktif saat ini; `"free"` diperlakukan sebagai belum berlangganan. */
  plan: Plan;
  /** Paket berbayar terakhir (termasuk jika sudah kedaluwarsa). */
  subscribedPlan: PaidPlan | null;
  billingCycle: SubscriptionBillingCycle | null;
  accessStatus: SubscriptionAccessStatus;
  isActive: boolean;
  startedAt: Date | null;
  endsAt: Date | null;
  quota: UserQuotaSummary;
};

export async function getSubscriptionRow(
  userId: string,
): Promise<Subscription | null> {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function getActiveSubscriptionWindow(
  userId: string,
  now: Date = new Date(),
) {
  const row = await getSubscriptionRow(userId);
  if (!row || row.status !== "active" || row.endsAt.getTime() <= now.getTime()) {
    return null;
  }
  return {
    plan: row.plan,
    billingCycle: row.billingCycle,
    startedAt: row.startedAt,
    endsAt: row.endsAt,
  };
}

/**
 * Ambil status langganan lengkap + kuota PRD bulan berjalan untuk profil user.
 * - Belum pernah berlangganan (`free`) -> `accessStatus: "inactive"`, `isActive: false`.
 * - Melewati `endsAt` -> `accessStatus: "expired"`, `isActive: false`, `plan: "free"`.
 * - Aktif -> hitung siklus bulanan (termasuk paket tahunan yang tetap reset bulanan).
 */
export async function getUserSubscriptionSummary(
  userId: string,
  now: Date = new Date(),
): Promise<UserSubscriptionSummary> {
  const sub = await getSubscriptionRow(userId);

  if (!sub) {
    return {
      plan: "free",
      subscribedPlan: null,
      billingCycle: null,
      accessStatus: "inactive",
      isActive: false,
      startedAt: null,
      endsAt: null,
      quota: {
        used: 0,
        limit: 0,
        remaining: 0,
        resetAt: null,
      },
    };
  }

  const isExpired = sub.status !== "active" || sub.endsAt.getTime() <= now.getTime();
  if (isExpired) {
    return {
      plan: "free",
      subscribedPlan: sub.plan,
      billingCycle: sub.billingCycle,
      accessStatus: "expired",
      isActive: false,
      startedAt: sub.startedAt,
      endsAt: sub.endsAt,
      quota: {
        used: 0,
        limit: 0,
        remaining: 0,
        resetAt: null,
      },
    };
  }

  const cycle = calculateCurrentQuotaCycle(sub.startedAt, sub.endsAt, now);
  const limit = getPlanMonthlyPrdLimit(sub.plan);

  let used = 0;
  if (cycle) {
    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(prdQuotaUsages)
      .where(
        and(
          eq(prdQuotaUsages.userId, userId),
          eq(prdQuotaUsages.cycleStart, cycle.cycleStart),
          or(
            eq(prdQuotaUsages.status, "consumed"),
            and(
              eq(prdQuotaUsages.status, "reserved"),
              gt(prdQuotaUsages.expiresAt, now),
            ),
          ),
        ),
      );
    used = countRow?.count ?? 0;
  }

  const remaining = limit === null ? null : Math.max(0, limit - used);

  return {
    plan: sub.plan,
    subscribedPlan: sub.plan,
    billingCycle: sub.billingCycle,
    accessStatus: "active",
    isActive: true,
    startedAt: sub.startedAt,
    endsAt: sub.endsAt,
    quota: {
      used,
      limit,
      remaining,
      resetAt: cycle?.cycleEnd ?? sub.endsAt,
    },
  };
}
