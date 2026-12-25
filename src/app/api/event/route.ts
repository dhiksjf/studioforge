import { clientIp, json, logEvent, rateLimit, resolveDevice } from "@/lib/server/core";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";
const ALLOWED = new Set(["upload", "import_ok", "import_fail", "preview", "download", "overflow_dialog", "bypass_used"]);

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { type?: string; detail?: Record<string, unknown>; localId?: string };
  if (!body.type || !ALLOWED.has(body.type)) return json({ ok: false }, 400);
  const ip = clientIp(req);
  const r = await resolveDevice(req, { localId: body.localId, touch: false, create: false });
  if (!r || !rateLimit("event:" + r.device.id, 90, 60_000)) return json({ ok: false }, 429);
  const d = body.detail && typeof body.detail === "object" ? JSON.parse(JSON.stringify(body.detail).slice(0, 1500)) : null;
  await logEvent(body.type, r.device.id, d, ip);
  if (body.type === "upload")
    await db.update(devices).set({ uploads: sql`${devices.uploads} + 1` }).where(eq(devices.id, r.device.id));
  return json({ ok: true });
}
