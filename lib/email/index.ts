import "server-only";

import { Resend } from "resend";
import { serverEnv } from "@/lib/env";
import {
  buildPaymentReceiptEmail,
  type PaymentReceiptEmailInput,
} from "./receipt-template";

export type { PaymentReceiptEmailInput } from "./receipt-template";
export { buildPaymentReceiptEmail } from "./receipt-template";

export type SendEmailResult =
  | { ok: true; messageId: string | null }
  | { ok: false; error: string };

let cachedClient: Resend | null = null;
let cachedApiKey: string | null = null;

function getResendClient(): Resend | null {
  const apiKey = serverEnv.resendApiKey();
  if (!apiKey) return null;
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new Resend(apiKey);
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

/**
 * Kirim satu email bukti pembayaran melalui Resend.
 * Tidak melempar exception agar kegagalan email tidak menggagalkan aktivasi langganan.
 */
export async function sendPaymentReceiptEmail(
  input: PaymentReceiptEmailInput,
): Promise<SendEmailResult> {
  const client = getResendClient();
  if (!client) {
    const message = "RESEND_API_KEY belum dikonfigurasi; email bukti pembayaran dilewati.";
    console.warn(`[email] ${message} (order=${input.orderId})`);
    return { ok: false, error: message };
  }

  try {
    const { subject, html, text } = buildPaymentReceiptEmail(input);
    const { data, error } = await client.emails.send({
      from: serverEnv.emailFrom(),
      to: input.to,
      subject,
      html,
      text,
      headers: {
        "X-Order-Id": input.orderId,
      },
    });

    if (error) {
      console.error(`[email] gagal mengirim bukti pembayaran (order=${input.orderId}):`, error);
      return { ok: false, error: error.message };
    }

    return { ok: true, messageId: data?.id ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[email] exception saat mengirim bukti pembayaran (order=${input.orderId}):`, error);
    return { ok: false, error: message };
  }
}
