import { formatRupiah } from "../subscription-plans";

export type PaymentReceiptEmailInput = {
  to: string;
  orderId: string;
  planName: string;
  billingCycleLabel: string;
  grossAmount: number;
  baseAmount: number;
  discountAmount: number;
  paymentMethod: string;
  startedAt: Date;
  endsAt: Date;
  subscriptionUrl: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateWib(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(date) + " WIB";
}

export function buildPaymentReceiptEmail(input: PaymentReceiptEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const periodRange = `${formatDateWib(input.startedAt)} – ${formatDateWib(input.endsAt)}`;
  const subject = `Bukti Pembayaran bisavibecoding — Paket ${input.planName} (${input.orderId})`;

  const discountLineText =
    input.discountAmount > 0
      ? `\nHarga paket: ${formatRupiah(input.baseAmount)}\nPotongan prorata upgrade: -${formatRupiah(input.discountAmount)}`
      : "";

  const text = [
    `Halo,`,
    ``,
    `Pembayaran langganan bisavibecoding kamu sudah berhasil diverifikasi dan paket kamu kini aktif.`,
    ``,
    `Rincian Pembayaran:`,
    `- Paket: ${input.planName} (${input.billingCycleLabel})`,
    `- Nominal dibayar: ${formatRupiah(input.grossAmount)}${discountLineText}`,
    `- Metode pembayaran: ${input.paymentMethod}`,
    `- ID Order: ${input.orderId}`,
    `- Masa aktif: ${periodRange}`,
    ``,
    `Lihat detail langganan dan kuota PRD kamu di:`,
    input.subscriptionUrl,
    ``,
    `Terima kasih,`,
    `Tim bisavibecoding`,
  ].join("\n");

  const discountRowHtml =
    input.discountAmount > 0
      ? `
        <tr>
          <td style="padding:8px 0;color:#64748b;font-size:14px;">Harga paket</td>
          <td style="padding:8px 0;text-align:right;color:#0f172a;font-size:14px;">${escapeHtml(formatRupiah(input.baseAmount))}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#64748b;font-size:14px;">Potongan prorata upgrade</td>
          <td style="padding:8px 0;text-align:right;color:#15803d;font-size:14px;">-${escapeHtml(formatRupiah(input.discountAmount))}</td>
        </tr>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
    <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#15803d;">Pembayaran Berhasil</p>
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0f172a;">Paket ${escapeHtml(input.planName)} kamu sudah aktif</h1>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#475569;">
      Terima kasih telah berlangganan <strong>bisavibecoding</strong>. Berikut bukti pembayaran untuk transaksi kamu:
    </p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin-bottom:24px;">
      <tr>
        <td style="padding:10px 0;color:#64748b;font-size:14px;">Paket</td>
        <td style="padding:10px 0;text-align:right;font-weight:600;color:#0f172a;font-size:14px;">${escapeHtml(input.planName)} (${escapeHtml(input.billingCycleLabel)})</td>
      </tr>
      ${discountRowHtml}
      <tr>
        <td style="padding:10px 0;color:#64748b;font-size:14px;">Nominal dibayar</td>
        <td style="padding:10px 0;text-align:right;font-weight:700;color:#0f172a;font-size:15px;">${escapeHtml(formatRupiah(input.grossAmount))}</td>
      </tr>
      <tr>
        <td style="padding:10px 0;color:#64748b;font-size:14px;">Metode pembayaran</td>
        <td style="padding:10px 0;text-align:right;color:#0f172a;font-size:14px;">${escapeHtml(input.paymentMethod)}</td>
      </tr>
      <tr>
        <td style="padding:10px 0;color:#64748b;font-size:14px;">ID Order</td>
        <td style="padding:10px 0;text-align:right;font-family:monospace;color:#0f172a;font-size:13px;">${escapeHtml(input.orderId)}</td>
      </tr>
      <tr>
        <td style="padding:10px 0;color:#64748b;font-size:14px;vertical-align:top;">Masa aktif</td>
        <td style="padding:10px 0;text-align:right;color:#0f172a;font-size:13px;">${escapeHtml(periodRange)}</td>
      </tr>
    </table>

    <a href="${escapeHtml(input.subscriptionUrl)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:10px;">
      Lihat Halaman Langganan
    </a>

    <p style="margin:24px 0 0;font-size:12px;color:#94a3b8;">
      Email ini dikirim otomatis sebagai bukti pembayaran yang sah untuk transaksi di bisavibecoding.
    </p>
  </div>
</body>
</html>`;

  return { subject, html, text };
}
