import {
  clientIp,
  getSettings,
  json,
  logEvent,
  rateLimit,
  reapStale,
  resolveDevice,
  startConversion,
  withDeviceCookie,
} from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    localId?: string;
    sourceName?: string;
    outputName?: string;
    mode?: string;
  };
  const ip = clientIp(req);
  const r = await resolveDevice(req, { localId: body.localId });
  if (!r) return json({ ok: false, error: "No device" }, 400);
  const { device } = r;
  const s = await getSettings();
  if (device.blocked) {
    await logEvent("blocked_attempt", device.id, { action: "convert" }, ip);
    return json({ ok: false, code: "blocked", error: "This device has been blocked." }, 403);
  }
  if (s.paused) {
    await logEvent("paused_attempt", device.id, { action: "convert" }, ip);
    return json({ ok: false, code: "paused", error: s.pauseMessage, status: s }, 423);
  }
  if (!rateLimit("convert:" + device.id, 30, 10 * 60_000))
    return json({ ok: false, code: "rate", error: "Too many conversions. Slow down." }, 429);
  await reapStale();
  const mode = String(body.mode ?? "").slice(0, 20);
  const bypass = mode === "Bypass";
  if (bypass && !s.bypassEnabled)
    return json({ ok: false, code: "bypass_disabled", error: "Bypass mode is currently disabled." }, 403);
  const started = await startConversion(
    device,
    s.tokenCost,
    {
      sourceName: String(body.sourceName ?? "").slice(0, 200),
      outputName: String(body.outputName ?? "").slice(0, 60),
      mode,
      bypass,
    },
    ip,
  );
  if (!started) {
    await logEvent("no_tokens", device.id, { cost: s.tokenCost }, ip);
    return withDeviceCookie(
      json({ ok: false, code: "no_tokens", error: `You need ${s.tokenCost} token to convert. Redeem a code to get tokens.` }, 402),
      r,
    );
  }
  return withDeviceCookie(json({ ok: true, ticket: started.id, tokens: started.tokens, cost: s.tokenCost }), r);
}
