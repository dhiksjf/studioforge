import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireAdmin } from "@/lib/server/admin-auth";
import { getSettings, json, reapStale } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  await reapStale();
  const one = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows[0] as Record<string, string | number | null>;
  const [dev, conv, codes, series, recent, live] = await Promise.all([
    one(sql`select
      count(*)::int as total,
      count(*) filter (where last_seen > now() - interval '2 minutes')::int as online,
      count(*) filter (where last_seen > now() - interval '24 hours')::int as active24,
      count(*) filter (where first_seen > date_trunc('day', now()))::int as new_today,
      count(*) filter (where blocked)::int as blocked,
      coalesce(sum(tokens),0)::int as tokens_outstanding,
      coalesce(sum(total_redeemed),0)::int as tokens_redeemed,
      coalesce(sum(visits),0)::int as visits
      from devices`),
    one(sql`select
      count(*)::int as total,
      count(*) filter (where status='success')::int as success,
      count(*) filter (where status='failed')::int as failed,
      count(*) filter (where status in ('cancelled','needs_choice','expired'))::int as refunded,
      count(*) filter (where status='started')::int as running,
      count(*) filter (where bypass and status='success')::int as bypass,
      count(*) filter (where started_at > date_trunc('day', now()))::int as today,
      coalesce(avg(duration_ms) filter (where status='success'),0)::int as avg_ms,
      coalesce(sum(output_bytes) filter (where status='success'),0)::bigint::float8 as bytes,
      coalesce(sum(triangles) filter (where status='success'),0)::bigint::float8 as triangles
      from conversions`),
    one(sql`select
      count(*)::int as total,
      count(*) filter (where not disabled and uses < max_uses and (expires_at is null or expires_at > now()))::int as active,
      coalesce(sum(tokens*max_uses),0)::int as tokens_issued,
      coalesce(sum(uses),0)::int as uses
      from redeem_codes`),
    db.execute(sql`select to_char(d, 'MM-DD') as day,
      (select count(*) from conversions c where c.status='success' and date_trunc('day', c.started_at)=d)::int as ok,
      (select count(*) from conversions c where c.status in ('failed') and date_trunc('day', c.started_at)=d)::int as failed,
      (select count(*) from devices x where date_trunc('day', x.first_seen)=d)::int as devices,
      (select count(*) from redemptions r where date_trunc('day', r.created_at)=d)::int as redeems
      from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d order by d`),
    db.execute(sql`select e.id, e.type, e.detail, e.created_at, e.device_id, e.ip from events e order by e.id desc limit 14`),
    db.execute(sql`select id, browser, os, device_type, last_seen, last_path, tokens from devices where last_seen > now() - interval '2 minutes' order by last_seen desc limit 20`),
  ]);
  return json({
    settings: await getSettings(),
    devices: dev,
    conversions: conv,
    codes,
    series: series.rows,
    recent: recent.rows,
    live: live.rows,
  });
}
