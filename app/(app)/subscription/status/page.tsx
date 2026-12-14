import { PaymentStatus } from "./payment-status";

export const metadata = {
  title: "Status pembayaran — bisavibecoding",
};

export default function PaymentStatusPage() {
  return <PaymentStatus status="pending" />;
}
