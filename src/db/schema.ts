import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  serial,
  jsonb,
  bigint,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const devices = pgTable(
  "devices",
  {
    id: text("id").primaryKey(),
    fingerprint: text("fingerprint"),
    tokens: integer("tokens").notNull().default(0),
    ip: text("ip"),
    country: text("country"),
    userAgent: text("user_agent"),
    browser: text("browser"),
    os: text("os"),
    deviceType: text("device_type"),
    language: text("language"),
    timezone: text("timezone"),
    screen: text("screen"),
    cores: integer("cores"),
    memory: integer("memory"),
    gpu: text("gpu"),
    referrer: text("referrer"),
    visits: integer("visits").notNull().default(0),
    totalConversions: integer("total_conversions").notNull().default(0),
    failedConversions: integer("failed_conversions").notNull().default(0),
    totalRedeemed: integer("total_redeemed").notNull().default(0),
    tokensSpent: integer("tokens_spent").notNull().default(0),
    uploads: integer("uploads").notNull().default(0),
    blocked: boolean("blocked").notNull().default(false),
    note: text("note"),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
    lastPath: text("last_path"),
  },
  (t) => [index("devices_last_seen_idx").on(t.lastSeen), index("devices_fp_idx").on(t.fingerprint)],
);

export const redeemCodes = pgTable(
  "redeem_codes",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    tokens: integer("tokens").notNull(),
    maxUses: integer("max_uses").notNull().default(1),
    uses: integer("uses").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    disabled: boolean("disabled").notNull().default(false),
    note: text("note"),
    batch: text("batch"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("redeem_codes_code_idx").on(t.code)],
);

export const redemptions = pgTable(
  "redemptions",
  {
    id: serial("id").primaryKey(),
    codeId: integer("code_id").notNull(),
    code: text("code").notNull(),
    deviceId: text("device_id").notNull(),
    tokens: integer("tokens").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("redemptions_device_idx").on(t.deviceId),
    uniqueIndex("redemptions_code_device_idx").on(t.codeId, t.deviceId),
  ],
);

export const conversions = pgTable(
  "conversions",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id").notNull(),
    status: text("status").notNull().default("started"),
    sourceName: text("source_name"),
    outputName: text("output_name"),
    mode: text("mode"),
    bypass: boolean("bypass").notNull().default(false),
    cost: integer("cost").notNull().default(1),
    refunded: boolean("refunded").notNull().default(false),
    triangles: integer("triangles"),
    bodyparts: integer("bodyparts"),
    textures: integer("textures"),
    bones: integer("bones"),
    sequences: integer("sequences"),
    outputBytes: bigint("output_bytes", { mode: "number" }),
    outputFiles: integer("output_files"),
    durationMs: integer("duration_ms"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("conversions_device_idx").on(t.deviceId), index("conversions_started_idx").on(t.startedAt)],
);

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    deviceId: text("device_id"),
    type: text("type").notNull(),
    detail: jsonb("detail"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("events_created_idx").on(t.createdAt), index("events_device_idx").on(t.deviceId)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
});

/** One row per free-token grant. The unique key is what makes a grant non-repeatable. */
export const grants = pgTable(
  "grants",
  {
    key: text("key").primaryKey(),
    deviceId: text("device_id").notNull(),
    kind: text("kind").notNull(),
    ip: text("ip"),
    tokens: integer("tokens").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("grants_device_idx").on(t.deviceId), index("grants_ip_idx").on(t.ip, t.createdAt)],
);
