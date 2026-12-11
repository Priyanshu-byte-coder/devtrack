import type { ReactNode } from "react";
import IntlScope from "@/components/IntlScope";
import DashboardLayoutClient from "./DashboardLayoutClient";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <IntlScope namespaces="all">
      <DashboardLayoutClient>{children}</DashboardLayoutClient>
    </IntlScope>
  );
}
