import crypto from "node:crypto";
import type { PaymentOrderStatus } from "@/lib/db/schema";

/**
 * Format waktu untuk field `expiry.start_time` Midtrans Snap:
 * `YYYY-MM-DD HH:mm:ss +0700` (WIB).
 */
export function formatMidtransStartTime(date: Date): string {
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const wib = new Date(wibMs);
  const pad = (n: number) => String(n).padStart(2, "0");

  const yyyy = wib.getUTCFullYear();
  const mm = pad(wib.getUTCMonth() + 1);
  const dd = pad(wib.getUTCDate());
  const hh = pad(wib.getUTCHours());
  const mi = pad(wib.getUTCMinutes());
  const ss = pad(wib.getUTCSeconds());

  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} +0700`;
}

/** Generate ID order unik yang mematuhi batas panjang Midtrans (<= 50 karakter). */
export function generateOrderId(now: Date = new Date()): string {
  const ts = now.getTime().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `BVC-${ts}-${rand}`;
}

/**
 * Verifikasi `signature_key` webhook Midtrans:
 * SHA512(order_id + status_code + gross_amount + server_key)
 */
export function verifyMidtransSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
  serverKey: string;
}): boolean {
  if (
    !input.orderId ||
    !input.statusCode ||
    !input.grossAmount ||
    !input.signatureKey ||
    !input.serverKey
  ) {
    return false;
  }

  const expectedHex = crypto
    .createHash("sha512")
    .update(
      `${input.orderId}${input.statusCode}${input.grossAmount}${input.serverKey}`,
    )
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(input.signatureKey.trim().toLowerCase(), "utf8");

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Parse `gross_amount` Midtrans (contoh: `"19000.00"` atau `"19000"`) menjadi integer Rupiah.
 * Mengembalikan `null` jika format tidak valid atau memiliki sen selain `.00`.
 */
export function parseMidtransGrossAmount(raw: string | number): number | null {
  const normalized = String(raw).trim();
  const match = normalized.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;

  const integerPart = match[1];
  const decimalPart = match[2];
  if (decimalPart && !/^0+$/.test(decimalPart)) {
    return null;
  }

  const value = Number.parseInt(integerPart, 10);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  return value;
}

/** Mapping status transaksi Midtrans ke status internal order. */
export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string | null,
): PaymentOrderStatus {
  const tx = transactionStatus.trim().toLowerCase();
  const fraud = fraudStatus?.trim().toLowerCase();

  if (tx === "settlement") {
    return "paid";
  }

  if (tx === "capture") {
    if (fraud === "deny") return "failed";
    if (fraud === "challenge") return "pending";
    return "paid";
  }

  if (tx === "pending") {
    return "pending";
  }

  if (tx === "expire") {
    return "expired";
  }

  if (tx === "deny" || tx === "cancel" || tx === "failure") {
    return "failed";
  }

  return "pending";
}

export function formatPaymentMethodLabel(paymentType?: string | null): string {
  const normalized = paymentType?.trim().toLowerCase();
  if (!normalized || normalized === "qris" || normalized === "other_qris") {
    return "QRIS";
  }
  if (normalized === "gopay") return "QRIS (GoPay)";
  if (normalized === "shopeepay") return "QRIS (ShopeePay)";
  return normalized.replace(/_/g, " ").toUpperCase();
}
