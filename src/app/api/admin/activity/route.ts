import { and, desc, eq, gt, like, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const device = url.searchParams.get("device");
  const before = Number(url.searchParams.get("before"));
  const after = Number(url.searchParams.get("after"));
  const where: SQL[] = [];
  if (type && type !== "all") where.push(type.endsWith("*") ? like(events.type, type.slice(0, -1) + "%") : eq(events.type, type));
  if (device) where.push(eq(events.deviceId, device));
  if (before) where.push(lt(events.id, before));
  if (after) where.push(gt(events.id, after));
  const rows = await db
    .select()
    .from(events)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(events.id))
    .limit(Math.min(200, Number(url.searchParams.get("limit")) || 80));
  const counts = (
    await db.execute(sql`select type, count(*)::int as n from events where created_at > now() - interval '24 hours' group by type order by n desc`)
  ).rows;
  return json({ events: rows, counts });
}
