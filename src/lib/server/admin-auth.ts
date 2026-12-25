import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { clientIp, rateLimit, json } from "./core";

/*
 * No password lives in the source. A password changed in the control room is stored as a
 * scrypt hash in the database; until then ADMIN_PASSWORD from the environment is used.
 */
export const ADMIN_COOKIE = "sf_admin";
const TTL = 12 * 60 * 60 * 1000;
const HASH_KEY = "adminPasswordHash";
const SECRET_KEY = "adminSessionSecret";

function safeEq(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
const digest = (v: string) => createHash("sha256").update(v).digest("hex");

async function read(key: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return typeof row?.value === "string" ? row.value : null;
}
async function secret() {
  if (process.env.ADMIN_SECRET) return process.env.ADMIN_SECRET;
  await db.insert(settings).values({ key: SECRET_KEY, value: randomBytes(32).toString("hex") }).onConflictDoNothing();
  return (await read(SECRET_KEY))!;
}
/** Identifies the active password, so changing it invalidates every older session. */
async function passwordVersion() {
  return (await read(HASH_KEY)) ?? (process.env.ADMIN_PASSWORD ? digest(process.env.ADMIN_PASSWORD) : null);
}
export async function adminConfigured() {
  return (await passwordVersion()) !== null;
}
export async function checkPassword(pw: string) {
  const stored = await read(HASH_KEY);
  if (stored) {
    const [salt, hash] = stored.split(":");
    return safeEq(scryptSync(pw, salt, 32).toString("hex"), hash);
  }
  const env = process.env.ADMIN_PASSWORD;
  return !!env && safeEq(digest(pw), digest(env));
}
export async function setPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  const value = `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
  await db.insert(settings).values({ key: HASH_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}
const sign = async (exp: string) =>
  createHmac("sha256", await secret())
    .update(exp + "|" + (await passwordVersion()))
    .digest("hex");
export async function makeSession() {
  const exp = String(Date.now() + TTL);
  return `${exp}.${await sign(exp)}`;
}
export async function verifySession(token: string | undefined) {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  return !!exp && !!sig && Number(exp) > Date.now() && safeEq(sig, await sign(exp));
}
export async function isAdmin() {
  return verifySession((await cookies()).get(ADMIN_COOKIE)?.value);
}
/** Returns a 401 Response when not authenticated, otherwise null. */
export async function requireAdmin(req: Request) {
  if (await isAdmin()) return null;
  void req;
  return json({ error: "unauthorized" }, 401);
}
export function loginAllowed(req: Request) {
  // The global bucket still applies when a caller forges forwarding headers.
  return rateLimit("admin-login:" + clientIp(req), 6, 10 * 60_000) && rateLimit("admin-login:all", 40, 10 * 60_000);
}
export const sessionCookie = (req: Request) => ({
  httpOnly: true,
  sameSite: "strict" as const,
  secure: req.headers.get("x-forwarded-proto")?.startsWith("https") ?? false,
  path: "/",
  maxAge: TTL / 1000,
});
