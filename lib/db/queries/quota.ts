import "server-only";

import { and, eq, gt, lte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  documents,
  prdQuotaUsages,
  subscriptions,
} from "@/lib/db/schema";
import {
  calculateCurrentQuotaCycle,
  getPlanMonthlyPrdLimit,
} from "@/lib/subscription-plans";

/** TTL reservasi kuota agar proses crash tidak menahan jatah selamanya. */
const RESERVATION_TTL_MS = 10 * 60 * 1000;

export type PrdQuotaErrorCode =
  | "SUBSCRIPTION_REQUIRED"
  | "QUOTA_EXCEEDED"
  | "GENERATION_IN_PROGRESS";

export type ReservePrdQuotaResult =
  | {
      ok: true;
      reservationId: string | null;
      isRegeneration: boolean;
      used: number;
      limit: number | null;
      resetAt: Date;
    }
  | {
      ok: false;
      code: PrdQuotaErrorCode;
      message: string;
      used?: number;
      limit?: number | null;
      resetAt?: Date | null;
    };

/**
 * Reservasi kuota PRD secara atomic (aman dari race condition):
 * - Wajib punya paket berlangganan aktif.
 * - Jika project sudah pernah punya PRD (atau sudah `consumed`), regenerasi tidak memotong kuota lagi.
 * - Jika project baru: kunci per user dengan `pg_advisory_xact_lock`, cek kuota siklus bulanan
 *   (termasuk paket tahunan), lalu buat reservasi `reserved`.
 * - Pemanggil wajib memanggil `consumePrdQuotaReservation` saat berhasil atau
 *   `releasePrdQuotaReservation` saat gagal.
 */
export async function reservePrdQuota(
  userId: string,
  projectId: string,
  now: Date = new Date(),
): Promise<ReservePrdQuotaResult> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`prd_quota:${userId}`}))`,
    );

    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);

    if (!sub || sub.status !== "active" || sub.endsAt.getTime() <= now.getTime()) {
      return {
        ok: false,
        code: "SUBSCRIPTION_REQUIRED",
        message:
          "Kamu belum memiliki paket berlangganan aktif. Aktifkan paket untuk membuat PRD baru.",
      };
    }

    const cycle = calculateCurrentQuotaCycle(sub.startedAt, sub.endsAt, now);
    if (!cycle) {
      return {
        ok: false,
        code: "SUBSCRIPTION_REQUIRED",
        message:
          "Masa aktif langganan kamu sudah berakhir. Perpanjang paket untuk membuat PRD baru.",
      };
    }

    // Lepaskan reservasi menggantung yang sudah lewat TTL.
    await tx
      .update(prdQuotaUsages)
      .set({ status: "released", updatedAt: now })
      .where(
        and(
          eq(prdQuotaUsages.userId, userId),
          eq(prdQuotaUsages.status, "reserved"),
          lte(prdQuotaUsages.expiresAt, now),
        ),
      );

    const limit = getPlanMonthlyPrdLimit(sub.plan);

    const [countRow] = await tx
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
    const currentUsed = countRow?.count ?? 0;

    // Cek apakah project ini sudah pernah punya PRD (atau sudah tercatat consumed).
    const [existingDoc] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(eq(documents.projectId, projectId), eq(documents.type, "prd")),
      )
      .limit(1);

    const [existingConsumed] = await tx
      .select({ id: prdQuotaUsages.id })
      .from(prdQuotaUsages)
      .where(
        and(
          eq(prdQuotaUsages.projectId, projectId),
          eq(prdQuotaUsages.status, "consumed"),
        ),
      )
      .limit(1);

    if (existingDoc || existingConsumed) {
      return {
        ok: true,
        reservationId: null,
        isRegeneration: true,
        used: currentUsed,
        limit,
        resetAt: cycle.cycleEnd,
      };
    }

    // Cegah dua generasi bersamaan pada project baru yang sama.
    const [activeProjectReservation] = await tx
      .select({ id: prdQuotaUsages.id })
      .from(prdQuotaUsages)
      .where(
        and(
          eq(prdQuotaUsages.projectId, projectId),
          eq(prdQuotaUsages.status, "reserved"),
          gt(prdQuotaUsages.expiresAt, now),
        ),
      )
      .limit(1);

    if (activeProjectReservation) {
      return {
        ok: false,
        code: "GENERATION_IN_PROGRESS",
        message:
          "Pembuatan PRD untuk project ini sedang berlangsung. Tunggu hingga selesai.",
        used: currentUsed,
        limit,
        resetAt: cycle.cycleEnd,
      };
    }

    if (limit !== null && currentUsed >= limit) {
      const resetLabel = new Intl.DateTimeFormat("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(cycle.cycleEnd);

      return {
        ok: false,
        code: "QUOTA_EXCEEDED",
        message: `Kuota PRD bulanan kamu (${currentUsed}/${limit}) sudah habis. Kuota akan direset pada ${resetLabel} atau upgrade paket untuk batas lebih tinggi.`,
        used: currentUsed,
        limit,
        resetAt: cycle.cycleEnd,
      };
    }

    const [reservation] = await tx
      .insert(prdQuotaUsages)
      .values({
        userId,
        projectId,
        cycleStart: cycle.cycleStart,
        cycleEnd: cycle.cycleEnd,
        status: "reserved",
        expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
        updatedAt: now,
      })
      .returning({ id: prdQuotaUsages.id });

    return {
      ok: true,
      reservationId: reservation.id,
      isRegeneration: false,
      used: currentUsed + 1,
      limit,
      resetAt: cycle.cycleEnd,
    };
  });
}

export async function consumePrdQuotaReservation(
  reservationId: string,
): Promise<void> {
  await db
    .update(prdQuotaUsages)
    .set({
      status: "consumed",
      expiresAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(prdQuotaUsages.id, reservationId),
        eq(prdQuotaUsages.status, "reserved"),
      ),
    );
}

export async function releasePrdQuotaReservation(
  reservationId: string,
): Promise<void> {
  await db
    .update(prdQuotaUsages)
    .set({
      status: "released",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(prdQuotaUsages.id, reservationId),
        eq(prdQuotaUsages.status, "reserved"),
      ),
    );
}
