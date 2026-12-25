import { desc } from "drizzle-orm";
import { db } from "@/db";
import { conversions, devices, redeemCodes, redemptions } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export const dynamic = "force-dynamic";

const SOURCES = {
  codes: () => db.select().from(redeemCodes).orderBy(desc(redeemCodes.id)),
  devices: () => db.select().from(devices).orderBy(desc(devices.lastSeen)),
  conversions: () => db.select().from(conversions).orderBy(desc(conversions.startedAt)),
  redemptions: () => db.select().from(redemptions).orderBy(desc(redemptions.id)),
};

function cell(v: unknown) {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Stop spreadsheet apps from executing visitor-controlled text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const type = new URL(req.url).searchParams.get("type") as keyof typeof SOURCES;
  if (!Object.hasOwn(SOURCES, type)) return json({ error: "unknown export" }, 400);
  const rows: Record<string, unknown>[] = await SOURCES[type]().limit(50_000);
  const cols = Object.keys(rows[0] ?? {});
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="studioforge-${type}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
