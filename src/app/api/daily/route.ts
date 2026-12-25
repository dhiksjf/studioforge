import { clientIp, getSettings, json, rateLimit, resolveDevice } from "@/lib/server/core";
import { claimGrant } from "@/lib/server/grants";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { localId?: string };
  const ip = clientIp(req);
  if (!rateLimit("daily:" + ip, 20, 60_000)) return json({ ok: false, error: "Too many attempts." }, 429);
  const r = await resolveDevice(req, { localId: body.localId, touch: false, create: false });
  if (!r) return json({ ok: false, error: "Unknown device" }, 400);
  const s = await getSettings();
  const tokens = await claimGrant("daily", r.device, s.dailyTokens, ip);
  if (tokens === null) return json({ ok: false, error: "Daily tokens already claimed. Come back tomorrow (UTC)." }, 409);
  return json({ ok: true, added: s.dailyTokens, tokens });
}
