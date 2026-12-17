import { NextResponse } from "next/server";
import { z } from "zod";
import { streamText } from "@/lib/ai";
import { PRD_SYSTEM, buildPrdPrompt } from "@/lib/ai/prompts/prd";
import { logGeneration } from "@/lib/db/queries/generations";
import { getDocumentByType, upsertDocument } from "@/lib/db/queries/documents";
import {
  consumePrdQuotaReservation,
  releasePrdQuotaReservation,
  reservePrdQuota,
} from "@/lib/db/queries/quota";
import {
  guardProject,
  readJson,
  readTier,
  serverError,
} from "@/app/api/_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  projectId: z.string().min(1, "projectId wajib diisi."),
  tier: z.unknown().optional(),
});

export async function POST(request: Request) {
  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const guard = await guardProject(body.data.projectId);
  if (!guard.ok) return guard.response;

  const { project, userId } = guard;

  // Cek paket aktif & reservasi kuota secara atomic (aman dari race condition).
  const quota = await reservePrdQuota(userId, project.id);
  if (!quota.ok) {
    const status = quota.code === "GENERATION_IN_PROGRESS" ? 409 : 403;
    return NextResponse.json(
      {
        error: quota.message,
        code: quota.code,
        quota:
          quota.limit !== undefined
            ? {
                used: quota.used ?? 0,
                limit: quota.limit,
                resetAt: quota.resetAt ? quota.resetAt.toISOString() : null,
              }
            : undefined,
      },
      { status },
    );
  }

  const reservationId = quota.reservationId;

  try {
    return streamText({
      system: PRD_SYSTEM,
      prompt: buildPrdPrompt({
        projectName: project.name,
        description: project.description,
        techStack: project.techStack,
        conversation: project.conversation ?? [],
      }),
      tier: readTier(body.data.tier),
      temperature: 0.5,
      maxOutputTokens: 10000,
      onUsage: async (usage) => {
        try {
          await logGeneration({ projectId: project.id, usage });
        } catch (error) {
          console.error("[prd] gagal mencatat generation", error);
        }
      },
      onComplete: async ({ ok, text }) => {
        const trimmed = text.trim();
        if (!ok || trimmed.length === 0) {
          if (reservationId) {
            await releasePrdQuotaReservation(reservationId);
          }
          return;
        }

        try {
          const saved = await upsertDocument({
            projectId: project.id,
            userId,
            content: text,
          });
          if (!saved) {
            throw new Error("Gagal menyimpan hasil PRD. Kuota kamu tidak dikurangi.");
          }
          if (reservationId) {
            await consumePrdQuotaReservation(reservationId);
          }
        } catch (error) {
          if (reservationId) {
            await releasePrdQuotaReservation(reservationId);
          }
          throw error;
        }
      },
    });
  } catch (error) {
    if (reservationId) {
      await releasePrdQuotaReservation(reservationId).catch((releaseErr) => {
        console.error("[prd] gagal release reservasi kuota:", releaseErr);
      });
    }
    return serverError(error);
  }
}

/**
 * Simpan hasil generasi PRD. Dipanggil client setelah stream selesai supaya
 * teks yang tersimpan persis dengan yang dilihat user.
 *
 * Jika dipanggil langsung untuk project yang belum pernah memiliki PRD,
 * tetap melalui guard kuota backend agar tidak bisa dipakai untuk bypass.
 */
const saveSchema = z.object({
  projectId: z.string().min(1),
  content: z.string().min(1, "Isi PRD kosong."),
});

export async function PUT(request: Request) {
  const body = await readJson(request, saveSchema);
  if (!body.ok) return body.response;

  const guard = await guardProject(body.data.projectId);
  if (!guard.ok) return guard.response;

  const existing = await getDocumentByType(guard.project.id, guard.userId, "prd");
  let reservationId: string | null = null;

  if (!existing) {
    const quota = await reservePrdQuota(guard.userId, guard.project.id);
    if (!quota.ok) {
      const status = quota.code === "GENERATION_IN_PROGRESS" ? 409 : 403;
      return NextResponse.json(
        { error: quota.message, code: quota.code },
        { status },
      );
    }
    reservationId = quota.reservationId;
  }

  try {
    const document = await upsertDocument({
      projectId: guard.project.id,
      userId: guard.userId,
      content: body.data.content,
    });
    if (!document) {
      if (reservationId) await releasePrdQuotaReservation(reservationId);
      return serverError(new Error("upsertDocument mengembalikan null"));
    }
    if (reservationId) {
      await consumePrdQuotaReservation(reservationId);
    }
    return Response.json({ documentId: document.id, version: document.version });
  } catch (error) {
    if (reservationId) {
      await releasePrdQuotaReservation(reservationId).catch(() => undefined);
    }
    return serverError(error);
  }
}
