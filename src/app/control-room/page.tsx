import type { Metadata } from "next";
import AdminApp from "@/components/admin/AdminApp";
import { isAdmin } from "@/lib/server/admin-auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Control room", robots: { index: false, follow: false } };

export default async function Page() {
  return <AdminApp initialAuthed={await isAdmin()} />;
}
