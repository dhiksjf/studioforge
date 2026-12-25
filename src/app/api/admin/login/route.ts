import { ADMIN_COOKIE, adminConfigured, checkPassword, loginAllowed, makeSession, sessionCookie } from "@/lib/server/admin-auth";
import { clientIp, json, logEvent } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!loginAllowed(req)) return json({ ok: false, error: "Too many attempts. Try again in 10 minutes." }, 429);
  const body = (await req.json().catch(() => ({}))) as { password?: string };
  if (!(await adminConfigured()))
    return json({ ok: false, error: "Admin is disabled. Set the ADMIN_PASSWORD environment variable." }, 503);
  if (typeof body.password !== "string" || !(await checkPassword(body.password))) {
    await logEvent("admin_login_fail", null, null, ip);
    await new Promise((r) => setTimeout(r, 700));
    return json({ ok: false, error: "Wrong password." }, 401);
  }
  await logEvent("admin_login", null, null, ip);
  const res = json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, await makeSession(), sessionCookie(req));
  return res;
}
