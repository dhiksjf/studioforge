import { ADMIN_COOKIE, checkPassword, loginAllowed, makeSession, requireAdmin, sessionCookie, setPassword } from "@/lib/server/admin-auth";
import { clientIp, json, logEvent } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  if (!loginAllowed(req)) return json({ ok: false, error: "Too many attempts. Try again later." }, 429);
  const b = (await req.json().catch(() => ({}))) as { current?: string; next?: string };
  if (typeof b.current !== "string" || !(await checkPassword(b.current)))
    return json({ ok: false, error: "Current password is wrong." }, 400);
  if (typeof b.next !== "string" || b.next.length < 10 || b.next.length > 200)
    return json({ ok: false, error: "New password must be at least 10 characters." }, 400);
  await setPassword(b.next);
  await logEvent("admin_password", null, null, clientIp(req));
  const res = json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, await makeSession(), sessionCookie(req));
  return res;
}
