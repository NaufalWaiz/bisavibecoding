import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/supabase/server";
import { getUserSubscriptionSummary } from "@/lib/db/queries/subscriptions";
import { errorResponse } from "@/app/api/_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return errorResponse("Belum login.", 401);
  }

  const summary = await getUserSubscriptionSummary(user.id);

  return NextResponse.json(
    {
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
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
