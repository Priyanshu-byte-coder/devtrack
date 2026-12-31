import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import IntlScope from "@/components/IntlScope";
import RunLoader from "@/components/run/RunLoader";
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
            <RunLoader label={t("loading")} />
          </main>
        }
      >
        {children}
      </DashboardLayoutClient>
    </IntlScope>
  );
}
