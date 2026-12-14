import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/db/queries/profiles";
import { SubscriptionClient } from "./subscription-client";

export const metadata = {
  title: "Berlangganan — bisavibecoding",
  description: "Lihat harga, paket, dan kuota PRD bisavibecoding.",
};

function getStarterSandboxLink() {
  const value = process.env.MIDTRANS_SANDBOX_STARTER_MONTHLY_LINK;
  if (!value) return undefined;

  try {
    const url = new URL(value);
    if (
      url.origin === "https://app.sandbox.midtrans.com" &&
      !url.username &&
      !url.password &&
      /^\/payment-links\/[\w-]+\/?$/.test(url.pathname)
    ) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

export default async function SubscriptionPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const profile = await getProfile(user.id);

  return (
    <SubscriptionClient
      profilePlan={profile?.plan}
      starterSandboxLink={getStarterSandboxLink()}
    />
  );
}
