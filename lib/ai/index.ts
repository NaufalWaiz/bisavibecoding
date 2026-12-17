/**
 * Satu pintu untuk semua interaksi LLM.
 *
 * Integrasi LimitRouter HANYA hidup di file ini (+ `models.ts`). Route handler
 * dan komponen tidak pernah tahu provider apa yang dipakai — mereka hanya
 * bicara dalam `tier` (`'default' | 'premium'`). Kalau nanti gateway diganti,
 * cukup ubah file ini.
 */
import "server-only";

import { createOpenAI } from "@ai-sdk/openai";
import {
  generateObject,
  streamText as aiStreamText,
  type LanguageModelUsage,
  type CoreMessage,
} from "ai";
import type { z } from "zod";
import { serverEnv } from "@/lib/env";
import {
  resolveModel,
  resolveModelCandidates,
  type ModelTier,
} from "./models";
import { STREAM_ERROR_MARKER } from "./stream-error";

export type { ModelTier } from "./models";

/**
 * Klien LimitRouter (OpenAI-compatible). Dibuat lazy + di-cache agar env hanya
 * dibaca saat benar-benar dipakai, bukan saat modul diimpor.
 */
let cachedProvider: ReturnType<typeof createOpenAI> | null = null;

function limitRouter() {
  if (!cachedProvider) {
    cachedProvider = createOpenAI({
      apiKey: serverEnv.limitRouterApiKey(),
      baseURL: serverEnv.limitRouterBaseUrl(),
      name: "limitrouter",
    });
  }
  return cachedProvider;
}

/** Ambil model LimitRouter berdasarkan slug. Internal — jangan diekspor keluar lib/ai. */
function modelBySlug(slug: string) {
  return limitRouter().chat(slug);
}

/** Ringkasan pemakaian token untuk dicatat ke tabel `generations`. */
export type UsageReport = {
  model: string;
  promptTokens: number;
  completionTokens: number;
};

function toUsageReport(
  modelSlug: string,
  usage: LanguageModelUsage | undefined,
): UsageReport {
  return {
    model: modelSlug,
    promptTokens: usage?.promptTokens ?? 0,
    completionTokens: usage?.completionTokens ?? 0,
  };
}

export type StreamOptions = {
  system: string;
  prompt?: string;
  messages?: CoreMessage[];
  tier?: ModelTier;
  temperature?: number;
  maxOutputTokens?: number;
  /** Dipanggil setelah stream selesai — dipakai untuk mencatat biaya. */
  onUsage?: (usage: UsageReport) => void | Promise<void>;
  /**
   * Dipanggil tepat satu kali ketika stream berakhir (sukses, gagal, atau dibatalkan).
   * Dipakai untuk finalisasi/rollback reservasi kuota PRD di server.
   */
  onComplete?: (outcome: { ok: boolean; text: string }) => void | Promise<void>;
};

/**
 * Terjemahkan error dari gateway menjadi kalimat yang bisa ditindaklanjuti.
 *
 * Gateway mengembalikan alasan yang spesifik (slug tidak ada, kredit kurang);
 * pesan itu jauh lebih berguna daripada "generasi gagal", jadi diteruskan.
 */
export function describeAiError(error: unknown): string {
  const visited = new Set<unknown>();

  function dig(current: unknown): string | null {
    if (!current || typeof current !== "object" || visited.has(current)) return null;
    visited.add(current);

    const candidate = current as {
      responseBody?: unknown;
      message?: unknown;
      lastError?: unknown;
      cause?: unknown;
      errors?: unknown;
    };

    if (typeof candidate.responseBody === "string" && candidate.responseBody) {
      try {
        const parsed = JSON.parse(candidate.responseBody) as {
          error?: { message?: string };
        };
        if (parsed.error?.message) return parsed.error.message;
      } catch {
        // Body bukan JSON — pakai apa adanya di bawah.
      }
    }

    if (typeof candidate.message === "string") {
      if (candidate.message.includes("ENOTFOUND")) {
        return `Host gateway LLM tidak ditemukan. Periksa LIMITROUTER_BASE_URL (${candidate.message}).`;
      }
      if (/ECONNREFUSED|ETIMEDOUT|fetch failed/i.test(candidate.message)) {
        return `Gateway LLM tidak bisa dihubungi: ${candidate.message}`;
      }
    }

    return (
      dig(candidate.lastError) ??
      dig(candidate.cause) ??
      (Array.isArray(candidate.errors)
        ? candidate.errors.map(dig).find(Boolean) ?? null
        : null) ??
      (typeof candidate.message === "string" ? candidate.message : null)
    );
  }

  return dig(error) ?? "Generasi gagal karena alasan yang tidak dikenali.";
}

/**
 * Streaming teks bebas (mis. pertanyaan klarifikasi, PRD markdown).
 * Mengembalikan `Response` berisi `text/plain` stream — route tinggal
 * meneruskannya ke client.
 *
 * Stream dirakit manual (bukan `toTextStreamResponse()`) supaya kegagalan yang
 * terjadi SETELAH header terkirim tetap sampai ke client sebagai pesan, bukan
 * sebagai respons kosong.
 */
export function streamText(options: StreamOptions): Response {
  const tier = options.tier ?? "default";
  const candidates = resolveModelCandidates(tier);

  const encoder = new TextEncoder();
  let completed = false;
  const finishOnce = async (outcome: { ok: boolean; text: string }) => {
    if (completed) return;
    completed = true;
    await options.onComplete?.(outcome);
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let emitted = 0;
      const chunks: string[] = [];
      let lastFailure: unknown = null;

      for (let i = 0; i < candidates.length; i++) {
        const modelSlug = candidates[i];
        let attemptFailure: unknown = null;
        let attemptEmitted = 0;

        try {
          const result = aiStreamText({
            model: modelBySlug(modelSlug),
            system: options.system,
            ...(options.messages
              ? { messages: options.messages }
              : { prompt: options.prompt ?? "" }),
            temperature: options.temperature ?? 0.7,
            maxTokens: options.maxOutputTokens ?? 4000,
            maxRetries: 0,
            onError: ({ error }) => {
              attemptFailure = error;
            },
            onFinish: async ({ usage }) => {
              if (!attemptFailure) {
                await options.onUsage?.(toUsageReport(modelSlug, usage));
              }
            },
          });

          for await (const chunk of result.textStream) {
            attemptEmitted += chunk.length;
            emitted += chunk.length;
            chunks.push(chunk);
            controller.enqueue(encoder.encode(chunk));
          }
        } catch (error) {
          attemptFailure ??= error;
        }

        if (!attemptFailure && attemptEmitted > 0) {
          lastFailure = null;
          break;
        }

        lastFailure = attemptFailure;

        // Hanya pindah ke backup model kalau belum ada teks yang terlanjur dikirim ke client.
        if (emitted === 0 && i < candidates.length - 1) {
          const reason = attemptFailure
            ? describeAiError(attemptFailure)
            : "Respons kosong.";
          console.warn(
            `[ai] model ${modelSlug} gagal sebelum mengirim teks (${reason}); fallback ke ${candidates[i + 1]}`,
          );
          continue;
        }

        break;
      }

      // Stream kosong tanpa error tercatat tetap dianggap gagal: user tidak
      // boleh ditinggalkan dengan layar kosong tanpa penjelasan.
      if (lastFailure || emitted === 0) {
        const reason = lastFailure
          ? describeAiError(lastFailure)
          : "Gateway LLM tidak mengembalikan teks apa pun.";
        console.error(`[ai] stream gagal (tier=${tier}):`, reason);
        try {
          await finishOnce({ ok: false, text: "" });
        } catch (cbError) {
          console.error("[ai] onComplete gagal saat rollback:", cbError);
        }
        controller.enqueue(encoder.encode(`${STREAM_ERROR_MARKER}${reason}`));
      } else {
        try {
          await finishOnce({ ok: true, text: chunks.join("") });
        } catch (cbError) {
          const reason =
            cbError instanceof Error
              ? cbError.message
              : "Gagal memfinalisasi hasil generasi.";
          console.error("[ai] onComplete gagal:", cbError);
          controller.enqueue(encoder.encode(`${STREAM_ERROR_MARKER}${reason}`));
        }
      }

      controller.close();
    },
    async cancel() {
      try {
        await finishOnce({ ok: false, text: "" });
      } catch (cbError) {
        console.error("[ai] onComplete gagal saat cancel:", cbError);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

export type JsonOptions = {
  system: string;
  prompt: string;
  tier?: ModelTier;
  temperature?: number;
  maxOutputTokens?: number;
  /** Batas waktu per kandidat model (ms). Default 90 detik agar tidak menggantung. */
  timeoutMs?: number;
};

/**
 * Ambil objek JSON dari balasan model yang mungkin "berhias".
 *
 * Gateway ini tidak menjamin `response_format: json_object` dihormati — banyak
 * model tetap membungkus JSON dalam fence ```json, dan sebagian menambahi
 * kalimat pengantar. Parser toleran ini membuat lapisan task tidak bergantung
 * pada kebiasaan satu model tertentu.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();

  // Strip outer markdown fence secara greedy agar backtick di dalam string JSON tidak memotong isi.
  const outerFence = trimmed.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
  const greedyFence = trimmed.match(/```(?:json)?\s*([\s\S]*)\s*```/i);

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  const braceSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? trimmed.slice(firstBrace, lastBrace + 1)
      : null;

  const candidates = [
    trimmed,
    outerFence?.[1]?.trim(),
    greedyFence?.[1]?.trim(),
    braceSlice,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // Coba perbaiki trailing comma ringan sebelum '}' atau ']' jika ada.
      try {
        const cleaned = candidate.replace(/,\s*([}\]])/g, "$1");
        return JSON.parse(cleaned);
      } catch {
        // Coba kandidat berikutnya.
      }
    }
  }

  throw new StructuredGenerationError(
    `Balasan model bukan JSON yang bisa dibaca. Awal balasan: ${trimmed.slice(0, 200)}`,
  );
}

/**
 * Minta model mengembalikan JSON bebas, TANPA validasi schema.
 *
 * Memanggil endpoint OpenAI-compatible LimitRouter secara streaming (`stream: true`)
 * dengan `response_format: { type: "json_object" }`:
 * - `stream: true` membuat header & chunk langsung mengalir (anti `HeadersTimeoutError` 300s).
 * - `response_format: { type: "json_object" }` membuat model cepat seperti `glm-5.3-flash`
 *   patuh menghasilkan JSON murni tanpa keluar format Markdown.
 * - Dibatasi `timeoutMs` agar tidak pernah menggantung ratusan detik.
 */
export async function generateJson(
  options: JsonOptions,
): Promise<{ data: unknown; usage: UsageReport }> {
  const tier = options.tier ?? "default";
  const candidates = resolveModelCandidates(tier);
  const timeoutMs = options.timeoutMs ?? 150_000;
  const baseUrl = serverEnv.limitRouterBaseUrl().replace(/\/+$/, "");
  const apiKey = serverEnv.limitRouterApiKey();
  let lastError: unknown = null;

  for (let i = 0; i < candidates.length; i++) {
    const modelSlug = candidates[i];
    const startedAt = Date.now();
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model: modelSlug,
          temperature: options.temperature ?? 0.3,
          max_tokens: options.maxOutputTokens ?? 10000,
          stream: true,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `${options.system}\n\nPENTING: balas HANYA dengan satu objek JSON valid. Tanpa penjelasan, tanpa teks pembuka, tanpa fence markdown.`,
            },
            {
              role: "user",
              content: options.prompt,
            },
          ],
        }),
      });

      if (!response.ok || !response.body) {
        const errText = await response.text().catch(() => "");
        throw new Error(
          errText || `HTTP ${response.status} dari gateway LLM.`,
        );
      }

      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "";
      const chunks: string[] = [];
      let finishReason: string | null = null;
      let promptTokens = 0;
      let completionTokens = 0;
      let sawDone = false;

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          if (payload === "[DONE]") {
            sawDone = true;
            break;
          }
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{
                delta?: { content?: string | null };
                finish_reason?: string | null;
              }>;
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
              };
            };
            const deltaContent = parsed.choices?.[0]?.delta?.content;
            if (typeof deltaContent === "string" && deltaContent.length > 0) {
              chunks.push(deltaContent);
            }
            if (parsed.choices?.[0]?.finish_reason) {
              finishReason = parsed.choices[0].finish_reason;
            }
            if (parsed.usage) {
              promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
              completionTokens =
                parsed.usage.completion_tokens ?? completionTokens;
            }
          } catch {
            // Abaikan fragmen SSE non-JSON jika ada.
          }
        }

        if (sawDone) {
          await reader.cancel().catch(() => undefined);
          break;
        }
      }

      const text = chunks.join("");
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

      console.info(
        `[ai] generateJson model=${modelSlug} selesai dalam ${elapsedSec}s (len=${text.length}, finish=${finishReason ?? "unknown"})`,
      );

      if (finishReason === "length") {
        console.warn(
          `[ai] generateJson model ${modelSlug} terpotong karena batas maxTokens (len=${text.length})`,
        );
      }

      return {
        data: extractJson(text),
        usage: {
          model: modelSlug,
          promptTokens,
          completionTokens,
        },
      };
    } catch (error) {
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      lastError = error;
      if (i < candidates.length - 1) {
        console.warn(
          `[ai] generateJson model ${modelSlug} gagal setelah ${elapsedSec}s (${describeAiError(error)}); fallback ke ${candidates[i + 1]}`,
        );
      }
    }
  }

  throw lastError;
}

export class StructuredGenerationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StructuredGenerationError";
  }
}

export type StructuredOptions<T> = {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  tier?: ModelTier;
  temperature?: number;
  maxOutputTokens?: number;
  /** Nama schema — membantu model memahami bentuk yang diminta. */
  schemaName?: string;
  schemaDescription?: string;
};

export type StructuredResult<T> = {
  data: T;
  usage: UsageReport;
};

/**
 * Generasi output terstruktur + validasi Zod.
 *
 * Sesuai ARCHITECTURE §6: kalau validasi gagal, retry SATU kali dengan pesan
 * error dilampirkan, lalu gagal dengan rapi (`StructuredGenerationError`).
 */
export async function generateStructured<T>(
  options: StructuredOptions<T>,
): Promise<StructuredResult<T>> {
  const tier = options.tier ?? "default";
  const modelSlug = resolveModel(tier);

  const attempt = async (prompt: string) =>
    generateObject({
      model: modelBySlug(modelSlug),
      schema: options.schema,
      schemaName: options.schemaName,
      schemaDescription: options.schemaDescription,
      system: options.system,
      prompt,
      temperature: options.temperature ?? 0.3,
      maxTokens: options.maxOutputTokens ?? 8000,
    });

  try {
    const result = await attempt(options.prompt);
    return {
      data: result.object as T,
      usage: toUsageReport(modelSlug, result.usage),
    };
  } catch (firstError) {
    const reason =
      firstError instanceof Error ? firstError.message : String(firstError);

    try {
      const result = await attempt(
        `${options.prompt}\n\n---\nPercobaan sebelumnya GAGAL divalidasi dengan error berikut:\n${reason}\n\nPerbaiki dan kembalikan JSON yang benar-benar sesuai schema. Jangan tambahkan field di luar schema.`,
      );
      return {
        data: result.object as T,
        usage: toUsageReport(modelSlug, result.usage),
      };
    } catch (secondError) {
      throw new StructuredGenerationError(
        "Model gagal menghasilkan output yang lolos validasi setelah 2 percobaan.",
        { cause: secondError },
      );
    }
  }
}
