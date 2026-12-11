import type { ReactNode } from "react";
import IntlScope from "@/components/IntlScope";
import OptionalAppShell from "@/components/shell/OptionalAppShell";

export default function WrappedLayout({ children }: { children: ReactNode }) {
  return (
    <IntlScope namespaces={["wrapped", "languageShares"]}>
      <OptionalAppShell>{children}</OptionalAppShell>
    </IntlScope>
  );
}
