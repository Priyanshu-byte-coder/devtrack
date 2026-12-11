import type { ReactNode } from "react";
import IntlScope from "@/components/IntlScope";

export default function Layout({ children }: { children: ReactNode }) {
  return <IntlScope namespaces={["settings"]}>{children}</IntlScope>;
}
