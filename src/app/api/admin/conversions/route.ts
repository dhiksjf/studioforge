import { desc, eq, and, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { conversions } from "@/db/schema";
import { requireAdmin } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const deny = await requireAdmin(req);
  if (deny) return deny;
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const where: SQL[] = [];
  if (status && status !== "all") where.push(eq(conversions.status, status));
  const rows = await db
    .select()
    .from(conversions)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(conversions.startedAt))
    .limit(150);
  return json({ conversions: rows });
}
