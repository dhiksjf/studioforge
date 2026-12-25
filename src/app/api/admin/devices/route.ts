import { desc, asc, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const filter = url.searchParams.get("filter") || "all";
  const sort = url.searchParams.get("sort") || "lastSeen";
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
  const where: SQL[] = [];
  if (q)
    where.push(sql`(lower(${devices.id}) like ${"%" + q + "%"} or lower(coalesce(${devices.ip},'')) like ${"%" + q + "%"} or lower(coalesce(${devices.note},'')) like ${"%" + q + "%"} or lower(coalesce(${devices.browser},'')||' '||coalesce(${devices.os},'')) like ${"%" + q + "%"})`);
  if (filter === "online") where.push(sql`${devices.lastSeen} > now() - interval '2 minutes'`);
  if (filter === "blocked") where.push(sql`${devices.blocked}`);
  if (filter === "tokens") where.push(sql`${devices.tokens} > 0`);
  if (filter === "converted") where.push(sql`${devices.totalConversions} > 0`);
  if (filter === "redeemed") where.push(sql`${devices.totalRedeemed} > 0`);
  const cond = where.length ? sql.join(where, sql` and `) : undefined;
  const order =
    sort === "tokens" ? desc(devices.tokens)
    : sort === "conversions" ? desc(devices.totalConversions)
    : sort === "visits" ? desc(devices.visits)
    : sort === "firstSeen" ? asc(devices.firstSeen)
    : desc(devices.lastSeen);
  const rows = await db
    .select({
      device: devices,
      sharedFp: sql<number>`(select count(*)::int from devices d2 where d2.fingerprint is not null and d2.fingerprint = ${devices.fingerprint})`,
      sharedIp: sql<number>`(select count(*)::int from devices d3 where d3.ip = ${devices.ip})`,
    })
    .from(devices)
    .where(cond)
    .orderBy(order)
    .limit(50)
    .offset(page * 50);
  const [{ n }] = (await db.execute(sql`select count(*)::int as n from devices ${cond ? sql`where ${cond}` : sql``}`)).rows as { n: number }[];
  return json({
    total: n,
    devices: rows.map((r) => ({
      ...r.device,
      userAgent: undefined,
      online: Date.now() - r.device.lastSeen.getTime() < 120_000,
      sharedFp: r.sharedFp,
      sharedIp: r.sharedIp,
    })),
  });
}
