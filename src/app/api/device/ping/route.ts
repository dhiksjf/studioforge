import {
  clientIp,
  getSettings,
  json,
  logEvent,
  publicStatus,
  rateLimit,
  resolveDevice,
  withDeviceCookie,
  type DeviceInfo,
} from "@/lib/server/core";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { canClaim, claimGrant } from "@/lib/server/grants";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    localId?: string;
    info?: DeviceInfo;
    session?: boolean;
  };
  const ip = clientIp(req);
  if (!rateLimit("ping:" + ip, 120, 60_000)) return json({ error: "rate limited" }, 429);
  const r = await resolveDevice(req, { localId: body.localId, info: body.info });
  if (!r) return json({ error: "no device" }, 500);
  let device = r.device;
  if (body.session && !r.isNew) {
    [device] = await db
      .update(devices)
      .set({ visits: sql`${devices.visits} + 1` })
      .where(eq(devices.id, device.id))
      .returning();
    await logEvent("visit", device.id, { path: body.info?.path, referrer: body.info?.referrer }, ip);
  } else if (body.session && r.isNew) {
    await logEvent("visit", device.id, { path: body.info?.path, first: true }, ip);
  }
  const s = await getSettings();
  let tokens = device.tokens;
  let welcomed = 0;
  if (body.session && s.welcomeTokens > 0) {
    const balance = await claimGrant("welcome", device, s.welcomeTokens, ip);
    if (balance !== null) {
      tokens = balance;
      welcomed = s.welcomeTokens;
    }
  }
  const status = publicStatus(s);
  const res = json({
    deviceId: device.id,
    tokens,
    welcomed,
    dailyAvailable: s.dailyTokens > 0 && !device.blocked && (await canClaim("daily", device, ip)),
    blocked: device.blocked,
    status,
  });
  return withDeviceCookie(res, r);
}
