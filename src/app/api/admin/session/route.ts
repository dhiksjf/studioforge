import { isAdmin } from "@/lib/server/admin-auth";
import { json } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ admin: await isAdmin() });
}
