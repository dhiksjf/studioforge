import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversions, grants, redemptions } from "@/db/schema";
import { json, resolveDevice } from "@/lib/server/core";

export const dynamic = "force-dynamic";

/** The caller's own history. POST so the local device id stays out of URLs and logs. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { localId?: string };
  const r = await resolveDevice(req, { localId: body.localId, touch: false, create: false });
  if (!r) return json({ ok: false, error: "Unknown device" }, 400);
  const id = r.device.id;
  const [runs, codes, free] = await Promise.all([
    db.select().from(conversions).where(eq(conversions.deviceId, id)).orderBy(desc(conversions.startedAt)).limit(50),
    db.select().from(redemptions).where(eq(redemptions.deviceId, id)).orderBy(desc(redemptions.createdAt)).limit(30),
    db.select().from(grants).where(eq(grants.deviceId, id)).orderBy(desc(grants.createdAt)).limit(60),
  ]);
  const credits = [
    ...codes.map((c) => ({ label: "Code " + c.code, tokens: c.tokens, at: c.createdAt })),
    // Each grant stores one row per guard key; list the device key only.
    ...free
      .filter((g) => g.key.includes(":dev:"))
      .map((g) => ({ label: g.kind === "daily" ? "Daily bonus" : "Welcome bonus", tokens: g.tokens, at: g.createdAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  return json({
    ok: true,
    tokens: r.device.tokens,
    totalConversions: r.device.totalConversions,
    conversions: runs.map((c) => ({
      id: c.id,
      status: c.status,
      source: c.sourceName,
      output: c.outputName,
      mode: c.mode,
      cost: c.cost,
      refunded: c.refunded,
      triangles: c.triangles,
      bytes: c.outputBytes,
      at: c.startedAt,
    })),
    credits,
  });
}
