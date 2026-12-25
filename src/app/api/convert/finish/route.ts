import { clientIp, finishConversion, json, resolveDevice, type FinishBody } from "@/lib/server/core";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as FinishBody & { ticket?: string; localId?: string };
  const r = await resolveDevice(req, { localId: body.localId, touch: false, create: false });
  if (!r || typeof body.ticket !== "string") return json({ ok: false, error: "Unknown ticket" }, 400);
  const done = await finishConversion(r.device.id, body.ticket, body, clientIp(req));
  if (!done) return json({ ok: false, error: "Unknown ticket" }, 404);
  const [d] = await db.select({ tokens: devices.tokens }).from(devices).where(eq(devices.id, r.device.id));
  return json({ ok: true, status: done.status, tokens: d?.tokens ?? 0 });
}
