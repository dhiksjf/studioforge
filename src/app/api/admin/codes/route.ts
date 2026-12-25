import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { redeemCodes, redemptions } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json, logEvent, makeCode, normalizeCode } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const url = new URL(req.url);
  const filter = url.searchParams.get("filter") || "all";
  const q = (url.searchParams.get("q") || "").toUpperCase().trim();
  const cond = [];
  if (filter === "active")
    cond.push(sql`not ${redeemCodes.disabled} and ${redeemCodes.uses} < ${redeemCodes.maxUses} and (${redeemCodes.expiresAt} is null or ${redeemCodes.expiresAt} > now())`);
  if (filter === "used") cond.push(sql`${redeemCodes.uses} >= ${redeemCodes.maxUses}`);
  if (filter === "expired") cond.push(sql`${redeemCodes.expiresAt} is not null and ${redeemCodes.expiresAt} <= now()`);
  if (filter === "disabled") cond.push(eq(redeemCodes.disabled, true));
  if (q) cond.push(sql`(${redeemCodes.code} like ${"%" + q + "%"} or upper(coalesce(${redeemCodes.note},'')) like ${"%" + q + "%"} or upper(coalesce(${redeemCodes.batch},'')) like ${"%" + q + "%"})`);
  const rows = await db
    .select()
    .from(redeemCodes)
    .where(cond.length ? and(...cond) : undefined)
    .orderBy(desc(redeemCodes.id))
    .limit(500);
  const recent = await db.select().from(redemptions).orderBy(desc(redemptions.id)).limit(40);
  return json({ codes: rows, redemptions: recent });
}

export async function POST(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => ({}))) as {
    tokens?: number;
    count?: number;
    maxUses?: number;
    expiresAt?: string | null;
    note?: string;
    prefix?: string;
    custom?: string;
  };
  const tokens = Math.round(Number(b.tokens));
  if (!Number.isFinite(tokens) || tokens < 1 || tokens > 100000) return json({ error: "Tokens must be 1–100000" }, 400);
  const count = Math.min(200, Math.max(1, Math.round(Number(b.count) || 1)));
  const maxUses = Math.min(1_000_000, Math.max(1, Math.round(Number(b.maxUses) || 1)));
  let expiresAt: Date | null = null;
  if (b.expiresAt) {
    expiresAt = new Date(b.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) return json({ error: "Invalid expiry date" }, 400);
    if (expiresAt.getTime() < Date.now()) return json({ error: "Expiry date is in the past" }, 400);
  }
  const batch = count > 1 ? "B" + Date.now().toString(36).toUpperCase() : null;
  const made: string[] = [];
  const custom = b.custom ? normalizeCode(b.custom) : "";
  if (custom && count > 1) return json({ error: "Custom codes can only be created one at a time" }, 400);
  for (let i = 0; i < count; i++) {
    const code = custom || makeCode(b.prefix);
    const res = await db
      .insert(redeemCodes)
      .values({ code, tokens, maxUses, expiresAt, note: b.note?.slice(0, 200) || null, batch })
      .onConflictDoNothing()
      .returning({ code: redeemCodes.code });
    if (res.length) made.push(res[0].code);
    else if (custom) return json({ error: "That code already exists" }, 409);
    else i--;
  }
  await logEvent("admin_codes_created", null, { count, tokens, maxUses, expiresAt });
  return json({ ok: true, codes: made });
}

export async function PATCH(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => ({}))) as { id?: number; disabled?: boolean; note?: string; expiresAt?: string | null };
  if (typeof b.id !== "number") return json({ error: "id required" }, 400);
  const set: Partial<typeof redeemCodes.$inferInsert> = {};
  if (typeof b.disabled === "boolean") set.disabled = b.disabled;
  if (typeof b.note === "string") set.note = b.note.slice(0, 200);
  if (b.expiresAt !== undefined) set.expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;
  if (!Object.keys(set).length) return json({ error: "nothing to update" }, 400);
  await db.update(redeemCodes).set(set).where(eq(redeemCodes.id, b.id));
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  const batch = url.searchParams.get("batch");
  if (batch) await db.delete(redeemCodes).where(eq(redeemCodes.batch, batch));
  else if (Number.isFinite(id) && id > 0) await db.delete(redeemCodes).where(eq(redeemCodes.id, id));
  else return json({ error: "id required" }, 400);
  return json({ ok: true });
}
