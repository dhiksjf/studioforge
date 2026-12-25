import { createHash } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { devices, events, grants } from "@/db/schema";

type Device = typeof devices.$inferSelect;
export type GrantKind = "welcome" | "daily";

/** Network-wide ceilings, so rotating browser fingerprints cannot farm unlimited free tokens. */
const IP_DAILY_CAP: Record<GrantKind, number> = { welcome: 5, daily: 10 };

const utcDay = () => new Date().toISOString().slice(0, 10);
const hash = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 24);

/**
 * Two keys are claimed per grant: one for the device id and one for fingerprint + IP,
 * so clearing storage and cookies does not hand out a second grant.
 */
function grantKeys(kind: GrantKind, device: Device, ip: string) {
  const period = kind === "daily" ? ":" + utcDay() : "";
  const keys = [`${kind}:dev:${device.id}${period}`];
  if (device.fingerprint) keys.push(`${kind}:fp:${hash(device.fingerprint + "|" + ip)}${period}`);
  return keys;
}

export async function canClaim(kind: GrantKind, device: Device, ip: string) {
  for (const key of grantKeys(kind, device, ip)) {
    const [hit] = await db.select({ key: grants.key }).from(grants).where(eq(grants.key, key)).limit(1);
    if (hit) return false;
  }
  return true;
}

/** Returns the new balance, or null when the grant is not available. */
export async function claimGrant(kind: GrantKind, device: Device, tokens: number, ip: string) {
  if (tokens < 1 || device.blocked || !device.fingerprint) return null;
  const since = new Date(Date.now() - 86_400_000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(distinct ${grants.deviceId})::int` })
    .from(grants)
    .where(and(eq(grants.ip, ip), eq(grants.kind, kind), gt(grants.createdAt, since)));
  if (n >= IP_DAILY_CAP[kind]) return null;
  const keys = grantKeys(kind, device, ip);
  try {
    return await db.transaction(async (tx) => {
      const made = await tx
        .insert(grants)
        .values(keys.map((key) => ({ key, kind, ip, tokens, deviceId: device.id })))
        .onConflictDoNothing()
        .returning({ key: grants.key });
      // Any already-claimed key means this person had the grant: roll back.
      if (made.length !== keys.length) throw new Error("claimed");
      const [d] = await tx
        .update(devices)
        .set({ tokens: sql`${devices.tokens} + ${tokens}` })
        .where(eq(devices.id, device.id))
        .returning({ tokens: devices.tokens });
      await tx.insert(events).values({ type: "grant", deviceId: device.id, detail: { kind, tokens }, ip });
      return d.tokens;
    });
  } catch {
    return null;
  }
}
