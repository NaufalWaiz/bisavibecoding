import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getUserSubscriptionSummary } from "@/lib/db/queries/subscriptions";
import { SubscriptionClient } from "./subscription-client";

export const metadata = {
  title: "Berlangganan — bisavibecoding",
  description: "Lihat harga, paket, dan kuota PRD bisavibecoding.",
};

export default async function SubscriptionPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const summary = await getUserSubscriptionSummary(user.id);

  return (
    <SubscriptionClient
      subscription={{
        plan: summary.plan,
        subscribedPlan: summary.subscribedPlan,
        billingCycle: summary.billingCycle,
        accessStatus: summary.accessStatus,
        isActive: summary.isActive,
        startedAt: summary.startedAt ? summary.startedAt.toISOString() : null,
        endsAt: summary.endsAt ? summary.endsAt.toISOString() : null,
        quota: {
          used: summary.quota.used,
          limit: summary.quota.limit,
          remaining: summary.quota.remaining,
          resetAt: summary.quota.resetAt
            ? summary.quota.resetAt.toISOString()
            : null,
        },
      }}
    />
  );
}
