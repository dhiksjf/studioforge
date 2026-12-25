import { ADMIN_COOKIE } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export async function POST() {
  const res = json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
