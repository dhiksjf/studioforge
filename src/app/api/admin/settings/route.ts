import { requireAdmin } from "@/lib/server/admin-auth";
import { getSettings, json, logEvent, saveSettings, type AppSettings } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return (await requireAdmin(req)) ?? json(await getSettings());
}
export async function POST(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => ({}))) as Partial<AppSettings>;
  const patch: Partial<AppSettings> = {};
  if (typeof b.paused === "boolean") patch.paused = b.paused;
  if (typeof b.pauseTitle === "string") patch.pauseTitle = b.pauseTitle.slice(0, 80);
  if (typeof b.pauseMessage === "string") patch.pauseMessage = b.pauseMessage.slice(0, 500);
  if (b.resumeAt === null || (typeof b.resumeAt === "string" && !Number.isNaN(Date.parse(b.resumeAt))))
    patch.resumeAt = b.resumeAt ? new Date(b.resumeAt).toISOString() : null;
  if (typeof b.tokenCost === "number") patch.tokenCost = Math.min(100, Math.max(1, Math.round(b.tokenCost)));
  if (typeof b.announcement === "string") patch.announcement = b.announcement.slice(0, 300);
  if (typeof b.redeemEnabled === "boolean") patch.redeemEnabled = b.redeemEnabled;
  if (typeof b.bypassEnabled === "boolean") patch.bypassEnabled = b.bypassEnabled;
  if (typeof b.welcomeTokens === "number") patch.welcomeTokens = Math.min(1000, Math.max(0, Math.round(b.welcomeTokens) || 0));
  if (typeof b.dailyTokens === "number") patch.dailyTokens = Math.min(1000, Math.max(0, Math.round(b.dailyTokens) || 0));
  await saveSettings(patch);
  await logEvent("admin_settings", null, patch as Record<string, unknown>);
  return json(await getSettings());
}
