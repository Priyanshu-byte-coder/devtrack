import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PullsHero from "@/components/dashboard/pulls/PullsHero";
import {
  CIAnalytics,
  IssueMetrics,
  PRMetrics,
} from "@/components/dashboard/widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pullRequests");
  return { title: t("pageTitle") };
}

export default function PullRequestsPage() {
  return (
    <>
      <PullsHero />
      <div className="dash-stack">
        <PRMetrics />
        <IssueMetrics />
        <CIAnalytics />
      </div>
    </>
  );
}
