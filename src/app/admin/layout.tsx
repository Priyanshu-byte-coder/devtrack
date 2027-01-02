import type { Metadata } from "next";
import type { ReactNode } from "react";
import AdminShell from "@/components/admin/AdminShell";
import { requireAdminPage } from "@/lib/admin/require-admin";

// For the DevTrack team only, so its text is in English and not in messages/.
export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · DevTrack admin" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const admin = await requireAdminPage();
  return <AdminShell login={admin.login}>{children}</AdminShell>;
}
