import { clientIp, getSettings, json, logEvent, rateLimit, redeem, resolveDevice, withDeviceCookie } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: string; localId?: string };
  const ip = clientIp(req);
  const r = await resolveDevice(req, { localId: body.localId });
  if (!r) return json({ ok: false, error: "No device" }, 400);
  const { device } = r;
  if (device.blocked) return json({ ok: false, error: "This device has been blocked." }, 403);
  const s = await getSettings();
  if (!s.redeemEnabled) return json({ ok: false, error: "Redeeming is temporarily disabled." }, 423);
  if (!rateLimit("redeem:d:" + device.id, 8, 10 * 60_000) || !rateLimit("redeem:ip:" + ip, 25, 10 * 60_000))
    return json({ ok: false, error: "Too many attempts. Wait a few minutes." }, 429);
  const result = await redeem(device, String(body.code ?? ""), ip);
  if (!result.ok) {
    await logEvent("redeem_fail", device.id, { code: String(body.code ?? "").slice(0, 40), error: result.error }, ip);
    return withDeviceCookie(json(result, 400), r);
  }
  return withDeviceCookie(json(result), r);
}
