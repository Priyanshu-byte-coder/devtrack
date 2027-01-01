import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import ReposHero from "@/components/dashboard/repos/ReposHero";
import {
  DiffTrend,
  InactiveRepos,
  LanguageBreakdown,
  PinnedRepos,
  RepoAnalytics,
  RepoContributionDistribution,
  TopRepos,
} from "@/components/dashboard/widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("repositories");
  return { title: t("pageTitle") };
}

export default function RepositoriesPage() {
  return (
    <>
      <ReposHero />
      <div className="dash-stack">
        <RepoAnalytics />
        <TopRepos />
        <div className="dash-split">
          <RepoContributionDistribution />
          <LanguageBreakdown />
        </div>
        <DiffTrend />
        <PinnedRepos />
        <InactiveRepos />
      </div>
    </>
  );
}
