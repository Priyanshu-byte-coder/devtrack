import type { ReactNode } from "react";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import AppShell from "@/components/shell/AppShell";
import IntlScope from "@/components/IntlScope";

/**
 * Layout for pages that are public but also part of the signed-in app
 * (leaderboard, compare, Year in Code): signed-in visitors keep the app
 * sidebar, everyone else gets the marketing page frame.
 */
export default async function OptionalAppShell({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getServerSession(authOptions);
  if (session)
    return (
      <IntlScope namespaces="all">
        <AppShell>{children}</AppShell>
      </IntlScope>
    );
  return <main className="nd-frame">{children}</main>;
}
