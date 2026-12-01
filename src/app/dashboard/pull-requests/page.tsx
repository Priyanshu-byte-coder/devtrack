import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageHeader, { SectionTitle } from "@/components/shell/PageHeader";
import {
  CIAnalytics,
  IssueMetrics,
  PRMetrics,
} from "@/components/dashboard/widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pullRequests");
  return { title: t("pageTitle") };
}

export default async function PullRequestsPage() {
  const t = await getTranslations("pullRequests");

  return (
    <>
      <PageHeader
        title={t("pageTitle")}
        description={t("pageDescription")}
      />

      <PRMetrics />

      <SectionTitle>{t("issuesAndCi")}</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-2">
        <IssueMetrics />
        <CIAnalytics />
      </div>
    </>
  );
}
