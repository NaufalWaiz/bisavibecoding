/**
 * Akses env terpusat.
 *
 * Dibaca *lazy* (fungsi, bukan konstanta modul) supaya `next build` tidak gagal
 * hanya karena env belum lengkap di mesin build. Yang penting: variabel rahasia
 * hanya pernah dibaca dari kode server.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Env \`${name}\` belum di-set. Salin \`.env.example\` ke \`.env.local\` dan isi.`,
    );
  }
  return value;
}

/** Env yang aman dipakai di browser (di-inline Next lewat prefix NEXT_PUBLIC_). */
export const publicEnv = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
};

/** Env rahasia — jangan pernah diimpor dari Client Component. */
export const serverEnv = {
  supabaseServiceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  databaseUrl: () => required("DATABASE_URL"),
  limitRouterApiKey: () => required("LIMITROUTER_API_KEY"),
  limitRouterBaseUrl: () => required("LIMITROUTER_BASE_URL"),
  aiModelDefault: () => required("AI_MODEL_DEFAULT"),
  aiModelPremium: () => required("AI_MODEL_PREMIUM"),
  aiModelFallback: () => process.env.AI_MODEL_FALLBACK?.trim() || null,
  midtransServerKey: () => required("MIDTRANS_SERVER_KEY"),
  midtransSignatureKey: () =>
    process.env.MIDTRANS_SIGNATURE_KEY?.trim() || required("MIDTRANS_SERVER_KEY"),
  midtransClientKey: () => process.env.MIDTRANS_CLIENT_KEY?.trim() ?? "",
  midtransIsProduction: () => process.env.MIDTRANS_IS_PRODUCTION === "true",
  appUrl: () => {
    const raw =
      process.env.APP_URL?.trim() ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "") ||
      "http://localhost:3000";
    return raw.replace(/\/+$/, "");
  },
  resendApiKey: () => process.env.RESEND_API_KEY?.trim() || null,
  emailFrom: () =>
    process.env.EMAIL_FROM?.trim() || "bisavibecoding <onboarding@resend.dev>",
};
