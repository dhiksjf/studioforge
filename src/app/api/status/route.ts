import { getSettings, json, publicStatus } from "@/lib/server/core";

export const dynamic = "force-dynamic";

export async function GET() {
  return json(publicStatus(await getSettings()));
}
