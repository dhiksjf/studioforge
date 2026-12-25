import { randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversions, devices, events, redeemCodes, redemptions, settings } from "@/db/schema";

/* ------------------------------------------------------------------ settings */
export type AppSettings = {
  paused: boolean;
  pauseTitle: string;
  pauseMessage: string;
  resumeAt: string | null;
  tokenCost: number;
  announcement: string;
  redeemEnabled: boolean;
  bypassEnabled: boolean;
  welcomeTokens: number;
  dailyTokens: number;
};
export const DEFAULT_SETTINGS: AppSettings = {
  paused: false,
  pauseTitle: "Converter paused",
  pauseMessage: "The converter is temporarily paused. Please check back soon.",
  resumeAt: null,
  tokenCost: 1,
  announcement: "",
  redeemEnabled: true,
  bypassEnabled: true,
  welcomeTokens: 3,
  dailyTokens: 1,
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out as AppSettings;
}
export async function saveSettings(patch: Partial<AppSettings>) {
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    await db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  }
}
export const publicStatus = (s: AppSettings) => ({
  paused: s.paused,
  pauseTitle: s.pauseTitle,
  pauseMessage: s.pauseMessage,
  resumeAt: s.resumeAt,
  tokenCost: s.tokenCost,
  announcement: s.announcement,
  redeemEnabled: s.redeemEnabled,
  bypassEnabled: s.bypassEnabled,
  welcomeTokens: s.welcomeTokens,
  dailyTokens: s.dailyTokens,
});

/* -------------------------------------------------------------------- utils */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function clientIp(req: Request): string {
  const h = req.headers;
  const raw =
    h.get("cf-connecting-ip") ||
    h.get("x-real-ip") ||
    (h.get("x-forwarded-for") || "").split(",")[0] ||
    "";
  return raw.trim().slice(0, 64) || "unknown";
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    return true;
  }
  b.n++;
  return b.n <= max;
}
export async function logEvent(
  type: string,
  deviceId: string | null,
  detail: Record<string, unknown> | null,
  ip?: string,
) {
  try {
    await db.insert(events).values({ type, deviceId, detail, ip: ip ?? null });
  } catch {
    /* logging must never break a request */
  }
}

/* ------------------------------------------------------------------ devices */
export type DeviceInfo = {
  fingerprint?: string;
  screen?: string;
  timezone?: string;
  language?: string;
  cores?: number;
  memory?: number;
  gpu?: string;
  referrer?: string;
  path?: string;
};
function parseUA(ua: string) {
  const browser =
    /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Safari\//.test(ua) ? "Safari"
    : "Other";
  const os =
    /Windows NT 10/.test(ua) ? "Windows 10/11"
    : /Windows/.test(ua) ? "Windows"
    : /Android ([\d.]+)/.test(ua) ? "Android " + /Android ([\d.]+)/.exec(ua)![1]
    : /iPhone|iPad|iPod/.test(ua) ? "iOS"
    : /Mac OS X/.test(ua) ? "macOS"
    : /CrOS/.test(ua) ? "ChromeOS"
    : /Linux/.test(ua) ? "Linux"
    : "Unknown";
  const deviceType = /iPad|Tablet/.test(ua) ? "tablet" : /Mobi|Android|iPhone/.test(ua) ? "mobile" : "desktop";
  return { browser, os, deviceType };
}
function readCookie(req: Request, name: string) {
  const c = req.headers.get("cookie") || "";
  for (const part of c.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

export type Resolved = {
  device: typeof devices.$inferSelect;
  isNew: boolean;
  cookie: string | null;
};
/** Finds (or creates) the device for this request. Cookie wins; the client's localStorage id is a fallback. */
export async function resolveDevice(
  req: Request,
  opts: { localId?: unknown; info?: DeviceInfo; touch?: boolean; create?: boolean } = {},
): Promise<Resolved | null> {
  const ip = clientIp(req);
  const ua = req.headers.get("user-agent") || "";
  const candidates = [readCookie(req, "sf_device"), typeof opts.localId === "string" ? opts.localId : ""].filter(
    (x) => UUID.test(x),
  );
  let device: typeof devices.$inferSelect | undefined;
  for (const id of candidates) {
    [device] = await db.select().from(devices).where(eq(devices.id, id)).limit(1);
    if (device) break;
  }
  let isNew = false;
  const info = opts.info || {};
  const parsed = parseUA(ua);
  const fields = {
    ip,
    country: req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || null,
    userAgent: ua.slice(0, 400),
    ...parsed,
    fingerprint: clip(info.fingerprint, 80),
    screen: clip(info.screen, 40),
    timezone: clip(info.timezone, 60),
    language: clip(info.language, 30),
    cores: num(info.cores),
    memory: num(info.memory),
    gpu: clip(info.gpu, 160),
    lastSeen: new Date(),
  };
  if (!device) {
    if (opts.create === false) return null;
    isNew = true;
    const id = candidates[0] && UUID.test(candidates[0]) ? candidates[0].toLowerCase() : randomUUID();
    [device] = await db
      .insert(devices)
      .values({ id, ...fields, referrer: clip(info.referrer, 300), lastPath: clip(info.path, 120), visits: 1 })
      .onConflictDoUpdate({ target: devices.id, set: { lastSeen: new Date() } })
      .returning();
    await logEvent("new_device", device.id, { browser: parsed.browser, os: parsed.os, type: parsed.deviceType }, ip);
  } else if (opts.touch !== false) {
    const set: Record<string, unknown> = { ...fields };
    // keep previously collected client data if this request didn't send any
    for (const k of ["fingerprint", "screen", "timezone", "language", "cores", "memory", "gpu"]) {
      if (set[k] == null) delete set[k];
    }
    if (info.path) set.lastPath = clip(info.path, 120);
    [device] = await db.update(devices).set(set).where(eq(devices.id, device.id)).returning();
  }
  const cookie = readCookie(req, "sf_device") === device.id ? null : device.id;
  return { device, isNew, cookie };
}
export function withDeviceCookie(res: NextResponse, r: Resolved | null) {
  if (r?.cookie)
    res.cookies.set("sf_device", r.cookie, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 730,
      secure: process.env.COOKIE_SECURE === "true",
    });
  return res;
}

/* --------------------------------------------------------------------- redeem */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeCode(prefix = "") {
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]);
  const body = [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join("")).join("-");
  return (prefix ? prefix.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) + "-" : "") + body;
}
export const normalizeCode = (c: string) => c.toUpperCase().replace(/\s+/g, "").slice(0, 40);

export async function redeem(device: typeof devices.$inferSelect, rawCode: string, ip: string) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false as const, error: "Enter a code." };
  try {
    return await db.transaction(async (tx) => {
      const [c] = await tx.select().from(redeemCodes).where(eq(redeemCodes.code, code)).limit(1);
      if (!c) return { ok: false as const, error: "Invalid code." };
      if (c.disabled) return { ok: false as const, error: "This code has been disabled." };
      if (c.expiresAt && c.expiresAt.getTime() < Date.now())
        return { ok: false as const, error: "This code has expired." };
      if (c.uses >= c.maxUses) return { ok: false as const, error: "This code has already been used." };
      const [dup] = await tx
        .select({ id: redemptions.id })
        .from(redemptions)
        .where(and(eq(redemptions.codeId, c.id), eq(redemptions.deviceId, device.id)))
        .limit(1);
      if (dup) return { ok: false as const, error: "You already redeemed this code." };
      const claimed = await tx
        .update(redeemCodes)
        .set({ uses: sql`${redeemCodes.uses} + 1` })
        .where(and(eq(redeemCodes.id, c.id), sql`${redeemCodes.uses} < ${redeemCodes.maxUses}`))
        .returning({ id: redeemCodes.id });
      if (!claimed.length) return { ok: false as const, error: "This code has already been used." };
      await tx.insert(redemptions).values({ codeId: c.id, code, deviceId: device.id, tokens: c.tokens });
      const [d] = await tx
        .update(devices)
        .set({
          tokens: sql`${devices.tokens} + ${c.tokens}`,
          totalRedeemed: sql`${devices.totalRedeemed} + ${c.tokens}`,
        })
        .where(eq(devices.id, device.id))
        .returning({ tokens: devices.tokens });
      await tx.insert(events).values({
        type: "redeem_ok",
        deviceId: device.id,
        detail: { code, tokens: c.tokens },
        ip,
      });
      return { ok: true as const, added: c.tokens, tokens: d.tokens };
    });
  } catch {
    return { ok: false as const, error: "Could not redeem right now. Try again." };
  }
}

/* ---------------------------------------------------------------- conversions */
export async function reapStale() {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000);
  const stale = await db
    .update(conversions)
    .set({ status: "expired", refunded: true, finishedAt: new Date(), error: "No completion report (tab closed?)" })
    .where(and(eq(conversions.status, "started"), lt(conversions.startedAt, cutoff)))
    .returning({ id: conversions.id, deviceId: conversions.deviceId, cost: conversions.cost });
  for (const s of stale)
    await db
      .update(devices)
      .set({
        tokens: sql`${devices.tokens} + ${s.cost}`,
        tokensSpent: sql`greatest(${devices.tokensSpent} - ${s.cost}, 0)`,
      })
      .where(eq(devices.id, s.deviceId));
  return stale.length;
}

export async function startConversion(
  device: typeof devices.$inferSelect,
  cost: number,
  meta: { sourceName?: string; outputName?: string; mode?: string; bypass?: boolean },
  ip: string,
) {
  return db.transaction(async (tx) => {
    const [d] = await tx
      .update(devices)
      .set({ tokens: sql`${devices.tokens} - ${cost}`, tokensSpent: sql`${devices.tokensSpent} + ${cost}` })
      .where(and(eq(devices.id, device.id), eq(devices.blocked, false), gt(devices.tokens, cost - 1)))
      .returning({ tokens: devices.tokens });
    if (!d) return null;
    const id = randomUUID();
    await tx.insert(conversions).values({
      id,
      deviceId: device.id,
      cost,
      sourceName: meta.sourceName ?? null,
      outputName: meta.outputName ?? null,
      mode: meta.mode ?? null,
      bypass: !!meta.bypass,
    });
    await tx.insert(events).values({
      type: "convert_start",
      deviceId: device.id,
      detail: { id, source: meta.sourceName, mode: meta.mode, bypass: !!meta.bypass },
      ip,
    });
    return { id, tokens: d.tokens };
  });
}

export type FinishBody = {
  status?: string;
  error?: string;
  triangles?: number;
  bodyparts?: number;
  textures?: number;
  bones?: number;
  sequences?: number;
  outputBytes?: number;
  outputFiles?: number;
};
export async function finishConversion(deviceId: string, id: string, body: FinishBody, ip: string) {
  const [c] = await db
    .select()
    .from(conversions)
    .where(and(eq(conversions.id, id), eq(conversions.deviceId, deviceId)))
    .limit(1);
  if (!c) return null;
  if (c.status !== "started") return c;
  const ok = body.status === "success";
  const status = ok ? "success" : ["failed", "cancelled", "needs_choice"].includes(body.status || "") ? body.status! : "failed";
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null);
  await db
    .update(conversions)
    .set({
      status,
      refunded: !ok,
      finishedAt: new Date(),
      durationMs: Date.now() - c.startedAt.getTime(),
      error: ok ? null : clip(body.error, 500) || status,
      triangles: n(body.triangles),
      bodyparts: n(body.bodyparts),
      textures: n(body.textures),
      bones: n(body.bones),
      sequences: n(body.sequences),
      outputBytes: n(body.outputBytes),
      outputFiles: n(body.outputFiles),
    })
    .where(eq(conversions.id, id));
  if (ok) {
    await db
      .update(devices)
      .set({ totalConversions: sql`${devices.totalConversions} + 1` })
      .where(eq(devices.id, deviceId));
  } else {
    await db
      .update(devices)
      .set({
        tokens: sql`${devices.tokens} + ${c.cost}`,
        tokensSpent: sql`greatest(${devices.tokensSpent} - ${c.cost}, 0)`,
        failedConversions: status === "failed" ? sql`${devices.failedConversions} + 1` : devices.failedConversions,
      })
      .where(eq(devices.id, deviceId));
  }
  await logEvent(
    ok ? "convert_ok" : status === "failed" ? "convert_fail" : "convert_refund",
    deviceId,
    { id, status, error: body.error?.slice(0, 200), triangles: body.triangles, bodyparts: body.bodyparts, bytes: body.outputBytes },
    ip,
  );
  return { ...c, status };
}
