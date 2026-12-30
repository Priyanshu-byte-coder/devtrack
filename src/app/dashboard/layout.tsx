import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import IntlScope from "@/components/IntlScope";
import KartLoader from "@/components/kart/KartLoader";
import DashboardLayoutClient from "./DashboardLayoutClient";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getTranslations("hq");
  return (
    <IntlScope namespaces="all">
      <DashboardLayoutClient
        loading={
          <main className="nd-frame">
            <KartLoader label={t("loading")} />
          </main>
        }
      >
        {children}
      </DashboardLayoutClient>
    </IntlScope>
  );
}
