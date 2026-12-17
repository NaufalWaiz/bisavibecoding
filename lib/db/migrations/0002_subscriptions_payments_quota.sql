CREATE TABLE "payment_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"billing_cycle" text NOT NULL,
	"order_type" text DEFAULT 'new' NOT NULL,
	"base_amount" integer NOT NULL,
	"discount_amount" integer DEFAULT 0 NOT NULL,
	"gross_amount" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"payment_method" text DEFAULT 'qris' NOT NULL,
	"snap_token" text,
	"snap_redirect_url" text,
	"midtrans_transaction_id" text,
	"midtrans_transaction_status" text,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"receipt_claimed_at" timestamp with time zone,
	"receipt_sent_at" timestamp with time zone,
	"raw_notification" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_orders_order_id_unique" UNIQUE("order_id")
);
--> statement-breakpoint
CREATE TABLE "prd_quota_usages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"cycle_start" timestamp with time zone NOT NULL,
	"cycle_end" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"billing_cycle" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"last_order_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_quota_usages" ADD CONSTRAINT "prd_quota_usages_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_quota_usages" ADD CONSTRAINT "prd_quota_usages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_orders_user_id_created_at_idx" ON "payment_orders" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_orders_status_expires_at_idx" ON "payment_orders" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "prd_quota_usages_user_cycle_status_idx" ON "prd_quota_usages" USING btree ("user_id","cycle_start","status");--> statement-breakpoint
CREATE INDEX "prd_quota_usages_project_status_idx" ON "prd_quota_usages" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "subscriptions_ends_at_idx" ON "subscriptions" USING btree ("ends_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "prd_quota_usages_project_active_uidx"
  ON "prd_quota_usages" ("project_id")
  WHERE "project_id" IS NOT NULL AND "status" IN ('reserved', 'consumed');
--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "prd_quota_usages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "subscriptions_select_own" ON "subscriptions";
--> statement-breakpoint
CREATE POLICY "subscriptions_select_own" ON "subscriptions"
  FOR SELECT TO authenticated USING (user_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "payment_orders_select_own" ON "payment_orders";
--> statement-breakpoint
CREATE POLICY "payment_orders_select_own" ON "payment_orders"
  FOR SELECT TO authenticated USING (user_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "prd_quota_usages_select_own" ON "prd_quota_usages";
--> statement-breakpoint
CREATE POLICY "prd_quota_usages_select_own" ON "prd_quota_usages"
  FOR SELECT TO authenticated USING (user_id = auth.uid());
--> statement-breakpoint
-- Tutup celah modifikasi `profiles.plan`/`credits` langsung dari Supabase client.
DROP POLICY IF EXISTS "profiles_update_own" ON "profiles";
--> statement-breakpoint
DROP POLICY IF EXISTS "profiles_insert_own" ON "profiles";
