import "server-only";

import { serverEnv } from "@/lib/env";
import { ORDER_EXPIRY_MINUTES } from "@/lib/subscription-plans";
import { formatMidtransStartTime } from "./utils";

export {
  formatMidtransStartTime,
  formatPaymentMethodLabel,
  generateOrderId,
  mapMidtransStatus,
  parseMidtransGrossAmount,
  verifyMidtransSignature,
} from "./utils";

function getSnapTransactionsEndpoint(): string {
  return serverEnv.midtransIsProduction()
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
}

function getCoreApiBaseUrl(): string {
  return serverEnv.midtransIsProduction()
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
}

export type MidtransStatusResponse = {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  transactionStatus: string;
  fraudStatus: string | null;
  paymentType: string | null;
  transactionId: string | null;
  raw: Record<string, unknown>;
};

/**
 * Cek status transaksi langsung ke Midtrans Core Status API (server-to-server).
 * Mengembalikan `null` jika transaksi belum tercatat (404) atau terjadi error jaringan/izin.
 */
export async function getMidtransTransactionStatus(
  orderId: string,
): Promise<MidtransStatusResponse | null> {
  const serverKey = serverEnv.midtransServerKey();
  const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;

  try {
    const response = await fetch(
      `${getCoreApiBaseUrl()}/v2/${encodeURIComponent(orderId)}/status`,
      {
        method: "GET",
        headers: {
          Authorization: authHeader,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );

    const data = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!data) return null;

    const statusCode =
      typeof data.status_code === "string" || typeof data.status_code === "number"
        ? String(data.status_code)
        : String(response.status);

    // 404 wajar saat token Snap baru dibuat namun user belum membuka/memindai QRIS.
    if (response.status === 404 || statusCode === "404") {
      return null;
    }

    if (!response.ok) {
      console.warn(
        `[midtrans/status] gagal cek status order=${orderId} (http=${response.status}, code=${statusCode})`,
      );
      return null;
    }

    const respOrderId = typeof data.order_id === "string" ? data.order_id : null;
    const txStatus =
      typeof data.transaction_status === "string" ? data.transaction_status : null;
    const grossAmount =
      typeof data.gross_amount === "string" || typeof data.gross_amount === "number"
        ? String(data.gross_amount)
        : null;

    if (!respOrderId || !txStatus || !grossAmount) {
      return null;
    }

    return {
      orderId: respOrderId,
      statusCode,
      grossAmount,
      transactionStatus: txStatus,
      fraudStatus: typeof data.fraud_status === "string" ? data.fraud_status : null,
      paymentType: typeof data.payment_type === "string" ? data.payment_type : null,
      transactionId:
        typeof data.transaction_id === "string" ? data.transaction_id : null,
      raw: data,
    };
  } catch (error) {
    console.warn(`[midtrans/status] error jaringan untuk order=${orderId}:`, error);
    return null;
  }
}

export type CreateSnapQrisInput = {
  orderId: string;
  itemId: string;
  itemName: string;
  grossAmount: number;
  customerEmail: string;
  createdAt: Date;
  expiryMinutes?: number;
  finishUrl: string;
};

export type CreateSnapQrisResult = {
  token: string;
  redirectUrl: string;
};

/**
 * Buat transaksi Midtrans Snap khusus metode QRIS dengan batas waktu 60 menit.
 */
export async function createSnapQrisTransaction(
  input: CreateSnapQrisInput,
): Promise<CreateSnapQrisResult> {
  const serverKey = serverEnv.midtransServerKey();
  const expiryMinutes = input.expiryMinutes ?? ORDER_EXPIRY_MINUTES;
  const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString("base64")}`;

  const payload = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: input.grossAmount,
    },
    item_details: [
      {
        id: input.itemId.slice(0, 50),
        price: input.grossAmount,
        quantity: 1,
        name: input.itemName.slice(0, 50),
      },
    ],
    customer_details: {
      email: input.customerEmail,
    },
    enabled_payments: ["other_qris"],
    expiry: {
      start_time: formatMidtransStartTime(input.createdAt),
      unit: "minutes",
      duration: expiryMinutes,
    },
    page_expiry: {
      duration: expiryMinutes,
      unit: "minutes",
    },
    callbacks: {
      finish: input.finishUrl,
    },
  };

  const response = await fetch(getSnapTransactionsEndpoint(), {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const data = (await response.json().catch(() => null)) as {
    token?: string;
    redirect_url?: string;
    error_messages?: string[];
  } | null;

  if (!response.ok || !data?.token || !data?.redirect_url) {
    const detail = data?.error_messages?.join("; ") || `HTTP ${response.status}`;
    throw new Error(`Midtrans Snap gagal membuat transaksi: ${detail}`);
  }

  return {
    token: data.token,
    redirectUrl: data.redirect_url,
  };
}
