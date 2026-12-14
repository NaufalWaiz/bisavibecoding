import Link from "next/link";
import { ArrowLeft, CircleCheck, CircleX, Clock, Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";

const statuses = {
  pending: {
    icon: Clock,
    title: "Menunggu konfirmasi pembayaran",
    description: "Selesaikan pembayaran di tab Midtrans. Untuk melihat hasil transaksi uji, periksa dashboard Midtrans Sandbox.",
  },
  paid: {
    icon: CircleCheck,
    title: "Pembayaran berhasil",
    description: "Pembayaranmu sudah dikonfirmasi.",
  },
  failed: {
    icon: CircleX,
    title: "Pembayaran gagal",
    description: "Kembali ke halaman paket untuk memulai checkout lagi.",
  },
  expired: {
    icon: Hourglass,
    title: "Pembayaran kedaluwarsa",
    description: "Batas waktu pembayaran telah lewat. Buka checkout baru untuk mencoba lagi.",
  },
} as const;

export function PaymentStatus({ status }: { status: keyof typeof statuses }) {
  const { icon: Icon, title, description } = statuses[status];

  return (
    <section className="mx-auto mt-8 max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8">
      <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-stronger">
        <Icon className="size-5" aria-hidden />
      </div>
      <h1 className="font-heading text-h2 text-foreground">{title}</h1>
      <p className="mt-2 max-w-md text-small text-muted-foreground">{description}</p>
      <Button asChild variant="outline" className="mt-6">
        <Link href="/subscription">
          <ArrowLeft className="size-4" aria-hidden />
          Kembali ke paket
        </Link>
      </Button>
    </section>
  );
}
