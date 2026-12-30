import type { ReactNode } from "react";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import AppShell from "@/components/shell/AppShell";
import IntlScope from "@/components/IntlScope";

/**
 * Like OptionalAppShell, for pages that reach the edges and draw their own
 * full-width sections.
 */
export default async function FullBleedAppShell({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getServerSession(authOptions);
  if (session)
    return (
      <IntlScope namespaces="all">
        <AppShell fullBleed>{children}</AppShell>
      </IntlScope>
    );
  return <main>{children}</main>;
}
