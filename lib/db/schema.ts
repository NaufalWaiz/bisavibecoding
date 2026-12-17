/**
 * Skema Drizzle — mengikuti `docs/DATABASE.md` persis.
 *
 * Relasi antar-artefak di sini adalah fondasi fitur pembeda (integritas
 * konteks): `documents.version` + `tasks.source_document_version` yang membuat
 * stale detection mungkin.
 */
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/* -------------------------------------------------------------------------- */
/* Tipe domain (dipakai juga oleh lapisan AI & UI)                            */
/* -------------------------------------------------------------------------- */

export type Plan = "free" | "starter" | "pro" | "ultra";
export type PaidPlan = "starter" | "pro" | "ultra";
export type SubscriptionBillingCycle = "monthly" | "annual";
export type SubscriptionAccessStatus = "inactive" | "active" | "expired";
export type PaymentOrderType = "new" | "upgrade" | "renewal";
export type PaymentOrderStatus = "pending" | "paid" | "failed" | "expired";
export type PrdQuotaStatus = "reserved" | "consumed" | "released";
export type ProjectStatus = "active" | "archived";
export type DocumentType = "prd" | "sdd" | "erd";
export type DocumentStatus = "draft" | "locked";
export type TaskStatus = "todo" | "in_progress" | "done" | "failed";
export type FeedbackOutcome = "success" | "failed";

/** Stack yang dipilih user saat membuat project. Disimpan di `projects.tech_stack`. */
export type TechStack = {
  framework: string;
  language: string;
  database: string;
  styling?: string;
  notes?: string;
};

/** Satu giliran percakapan intake ide (disimpan di `projects.conversation`). */
export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

/** Potongan konteks selektif per task — sengaja jsonb agar fleksibel. */
export type ContextSlice = {
  entities: string[];
  rules: string[];
  dependencies: string[];
};

/* -------------------------------------------------------------------------- */
/* Tabel                                                                       */
/* -------------------------------------------------------------------------- */

/** Memperluas `auth.users` Supabase; `id` sama dengan `auth.uid()`. */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  plan: text("plan").$type<Plan>().notNull().default("free"),
  credits: integer("credits").notNull().default(50),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    techStack: jsonb("tech_stack").$type<TechStack>(),
    /**
     * Transkrip percakapan intake ide (T1.3). Disimpan di project karena satu
     * project = satu alur ide → PRD.
     */
    conversation: jsonb("conversation")
      .$type<ConversationTurn[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text("status").$type<ProjectStatus>().notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("projects_user_id_idx").on(table.userId)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type").$type<DocumentType>().notNull(),
    content: text("content").notNull().default(""),
    /** Naik tiap kali dokumen di-lock ulang setelah diedit. Kunci stale detection. */
    version: integer("version").notNull().default(1),
    status: text("status").$type<DocumentStatus>().notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("documents_project_id_type_idx").on(table.projectId, table.type)],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("document_versions_document_id_idx").on(table.documentId),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sourceDocumentId: uuid("source_document_id").references(() => documents.id, {
      onDelete: "set null",
    }),
    /** Versi PRD saat task dibuat. Task stale bila documents.version lebih besar. */
    sourceDocumentVersion: integer("source_document_version"),
    title: text("title").notNull(),
    goal: text("goal").notNull(),
    filesTouched: jsonb("files_touched")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    contextSlice: jsonb("context_slice").$type<ContextSlice>(),
    acceptanceCriteria: jsonb("acceptance_criteria")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    finalPrompt: text("final_prompt").notNull(),
    status: text("status").$type<TaskStatus>().notNull().default("todo"),
    orderIndex: integer("order_index").notNull().default(0),
    isStale: boolean("is_stale").notNull().default(false),
    /**
     * Peringatan konsistensi non-blocking (T3.3): entity/fitur yang disebut task
     * tapi tidak ditemukan di PRD.
     */
    consistencyWarnings: jsonb("consistency_warnings")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("tasks_project_id_status_idx").on(table.projectId, table.status),
    index("tasks_source_document_id_idx").on(table.sourceDocumentId),
  ],
);

export const taskFeedback = pgTable(
  "task_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    outcome: text("outcome").$type<FeedbackOutcome>().notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("task_feedback_task_id_idx").on(table.taskId)],
);

export const generations = pgTable(
  "generations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    cost: numeric("cost", { precision: 12, scale: 6 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("generations_project_id_created_at_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "cascade" }),
    plan: text("plan").$type<PaidPlan>().notNull(),
    billingCycle: text("billing_cycle")
      .$type<SubscriptionBillingCycle>()
      .notNull(),
    status: text("status")
      .$type<SubscriptionAccessStatus>()
      .notNull()
      .default("active"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    lastOrderId: text("last_order_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("subscriptions_ends_at_idx").on(table.endsAt)],
);

export const paymentOrders = pgTable(
  "payment_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: text("order_id").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    plan: text("plan").$type<PaidPlan>().notNull(),
    billingCycle: text("billing_cycle")
      .$type<SubscriptionBillingCycle>()
      .notNull(),
    orderType: text("order_type")
      .$type<PaymentOrderType>()
      .notNull()
      .default("new"),
    baseAmount: integer("base_amount").notNull(),
    discountAmount: integer("discount_amount").notNull().default(0),
    grossAmount: integer("gross_amount").notNull(),
    status: text("status")
      .$type<PaymentOrderStatus>()
      .notNull()
      .default("pending"),
    paymentMethod: text("payment_method").notNull().default("qris"),
    snapToken: text("snap_token"),
    snapRedirectUrl: text("snap_redirect_url"),
    midtransTransactionId: text("midtrans_transaction_id"),
    midtransTransactionStatus: text("midtrans_transaction_status"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    receiptClaimedAt: timestamp("receipt_claimed_at", { withTimezone: true }),
    receiptSentAt: timestamp("receipt_sent_at", { withTimezone: true }),
    rawNotification: jsonb("raw_notification").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("payment_orders_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("payment_orders_status_expires_at_idx").on(
      table.status,
      table.expiresAt,
    ),
  ],
);

export const prdQuotaUsages = pgTable(
  "prd_quota_usages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    cycleStart: timestamp("cycle_start", { withTimezone: true }).notNull(),
    cycleEnd: timestamp("cycle_end", { withTimezone: true }).notNull(),
    status: text("status")
      .$type<PrdQuotaStatus>()
      .notNull()
      .default("reserved"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("prd_quota_usages_user_cycle_status_idx").on(
      table.userId,
      table.cycleStart,
      table.status,
    ),
    index("prd_quota_usages_project_status_idx").on(
      table.projectId,
      table.status,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Relasi                                                                      */
/* -------------------------------------------------------------------------- */

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  projects: many(projects),
  subscription: one(subscriptions, {
    fields: [profiles.id],
    references: [subscriptions.userId],
  }),
  paymentOrders: many(paymentOrders),
  prdQuotaUsages: many(prdQuotaUsages),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(profiles, {
    fields: [projects.userId],
    references: [profiles.id],
  }),
  documents: many(documents),
  tasks: many(tasks),
  generations: many(generations),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  project: one(projects, {
    fields: [documents.projectId],
    references: [projects.id],
  }),
  versions: many(documentVersions),
  tasks: many(tasks),
}));

export const documentVersionsRelations = relations(
  documentVersions,
  ({ one }) => ({
    document: one(documents, {
      fields: [documentVersions.documentId],
      references: [documents.id],
    }),
  }),
);

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  project: one(projects, {
    fields: [tasks.projectId],
    references: [projects.id],
  }),
  sourceDocument: one(documents, {
    fields: [tasks.sourceDocumentId],
    references: [documents.id],
  }),
  feedback: many(taskFeedback),
}));

export const taskFeedbackRelations = relations(taskFeedback, ({ one }) => ({
  task: one(tasks, {
    fields: [taskFeedback.taskId],
    references: [tasks.id],
  }),
}));

export const generationsRelations = relations(generations, ({ one }) => ({
  project: one(projects, {
    fields: [generations.projectId],
    references: [projects.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  profile: one(profiles, {
    fields: [subscriptions.userId],
    references: [profiles.id],
  }),
}));

export const paymentOrdersRelations = relations(paymentOrders, ({ one }) => ({
  profile: one(profiles, {
    fields: [paymentOrders.userId],
    references: [profiles.id],
  }),
}));

export const prdQuotaUsagesRelations = relations(prdQuotaUsages, ({ one }) => ({
  profile: one(profiles, {
    fields: [prdQuotaUsages.userId],
    references: [profiles.id],
  }),
  project: one(projects, {
    fields: [prdQuotaUsages.projectId],
    references: [projects.id],
  }),
}));

/* -------------------------------------------------------------------------- */
/* Tipe hasil select/insert                                                    */
/* -------------------------------------------------------------------------- */

export type Profile = typeof profiles.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type Document = typeof documents.$inferSelect;
export type DocumentVersion = typeof documentVersions.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type TaskFeedback = typeof taskFeedback.$inferSelect;
export type Generation = typeof generations.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type PaymentOrder = typeof paymentOrders.$inferSelect;
export type NewPaymentOrder = typeof paymentOrders.$inferInsert;
export type PrdQuotaUsage = typeof prdQuotaUsages.$inferSelect;
