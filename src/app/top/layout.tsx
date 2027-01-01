import type { ReactNode } from "react";
import OptionalAppShell from "@/components/shell/OptionalAppShell";
import BitGuide from "@/components/top/BitGuide";

export default function TopLayout({ children }: { children: ReactNode }) {
  return (
    <OptionalAppShell>
      {children}
      <BitGuide />
    </OptionalAppShell>
  );
}
