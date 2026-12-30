import type { ReactNode } from "react";
import IntlScope from "@/components/IntlScope";
import KartLoader from "@/components/kart/KartLoader";
import DashboardLayoutClient from "./DashboardLayoutClient";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <IntlScope namespaces="all">
      <DashboardLayoutClient
        loading={
          <main className="nd-frame">
            <KartLoader label="Loading your HQ" />
          </main>
        }
      >
        {children}
      </DashboardLayoutClient>
    </IntlScope>
  );
}
