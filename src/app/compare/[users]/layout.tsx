import type { ReactNode } from "react";
import IntlScope from "@/components/IntlScope";
import OptionalAppShell from "@/components/shell/OptionalAppShell";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <OptionalAppShell>
      <IntlScope namespaces={["settings"]}>{children}</IntlScope>
    </OptionalAppShell>
  );
}
