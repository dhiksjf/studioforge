import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversions, devices, events, redemptions } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json, logEvent } from "@/lib/server/core";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const { id } = await ctx.params;
  const [device] = await db.select().from(devices).where(eq(devices.id, id)).limit(1);
  if (!device) return json({ error: "not found" }, 404);
  const [conv, red, ev, twins] = await Promise.all([
    db.select().from(conversions).where(eq(conversions.deviceId, id)).orderBy(desc(conversions.startedAt)).limit(50),
    db.select().from(redemptions).where(eq(redemptions.deviceId, id)).orderBy(desc(redemptions.id)).limit(50),
    db.select().from(events).where(eq(events.deviceId, id)).orderBy(desc(events.id)).limit(80),
    db.execute(sql`select id, tokens, last_seen, ip from devices where id <> ${id} and ((fingerprint is not null and fingerprint = ${device.fingerprint}) or ip = ${device.ip}) order by last_seen desc limit 12`),
  ]);
  return json({ device, conversions: conv, redemptions: red, events: ev, related: twins.rows });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { addTokens?: number; setTokens?: number; blocked?: boolean; note?: string };
  const set: Record<string, unknown> = {};
  if (typeof b.addTokens === "number" && Number.isFinite(b.addTokens))
    set.tokens = sql`greatest(${devices.tokens} + ${Math.round(b.addTokens)}, 0)`;
  if (typeof b.setTokens === "number" && Number.isFinite(b.setTokens)) set.tokens = Math.max(0, Math.round(b.setTokens));
  if (typeof b.blocked === "boolean") set.blocked = b.blocked;
  if (typeof b.note === "string") set.note = b.note.slice(0, 300);
  if (!Object.keys(set).length) return json({ error: "nothing to update" }, 400);
  const [d] = await db.update(devices).set(set).where(eq(devices.id, id)).returning();
  if (!d) return json({ error: "not found" }, 404);
  await logEvent("admin_device_update", id, { addTokens: b.addTokens, setTokens: b.setTokens, blocked: b.blocked });
  return json({ ok: true, device: d });
}
