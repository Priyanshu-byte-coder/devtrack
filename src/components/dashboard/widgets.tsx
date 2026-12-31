"use client";

/**
 * Every dashboard widget, ready to place on a tab. Charts load lazily and
 * below-the-fold widgets mount when scrolled into view, so a tab only fetches
 * what it shows.
 */
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import LazyWidget from "@/components/LazyWidget";
import WidgetErrorBoundary from "@/components/WidgetErrorBoundary";
import WidgetRegion from "@/components/dashboard/WidgetRegion";
import ConsistencyScoreWidget from "@/components/ConsistencyScoreWidget";
import DailyNoteWidget from "@/components/DailyNoteWidget";
import GoalTrackerWidget from "@/components/GoalTracker";
import InactiveRepositoriesCard from "@/components/InactiveRepositoriesCard";
import IssueMetricsWidget from "@/components/IssueMetrics";
import LanguageBreakdownWidget from "@/components/LanguageBreakdown";
import PersonalRecordsWidget from "@/components/PersonalRecords";
import PinnedReposWidget from "@/components/PinnedReposWidget";
import RepoAnalyticsExplorer from "@/components/repo-analytics/RepoAnalyticsExplorer";
import StreakTrackerWidget from "@/components/StreakTracker";
import TopReposWidget from "@/components/TopRepos";
import WeeklySummaryCard from "@/components/WeeklySummaryCard";
import CIAnalyticsWidget from "@/components/CIAnalytics";
import MilestonePlannerWidget from "@/components/MilestonePlanner";
import { AIMentorWidget } from "@/components/AIMentorWidget";

function Skeleton({ tall = false }: { tall?: boolean }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="border-t-8 border-[var(--control-hover)] pt-5"
    >
      <div className="mb-5">
        <div className="dash-wait h-8 w-52" />
      </div>
      <div className={`dash-wait ${tall ? "h-[300px]" : "h-32"}`} />
    </div>
  );
}

const lazy = <P extends object>(
  loader: () => Promise<{ default: React.ComponentType<P> }>,
  tall = true
) => dynamic(loader, { ssr: false, loading: () => <Skeleton tall={tall} /> });

const ContributionGraphChart = lazy(
  () => import("@/components/ContributionGraph")
);
const ContributionHeatmapChart = lazy(
  () => import("@/components/ContributionHeatmap")
);
const RepoContributionDistributionChart = lazy(
  () => import("@/components/RepoContributionDistribution")
);
const DiffTrendChart = lazy(() => import("@/components/DiffTrendChart"));
const CodingActivityInsightsCard = lazy(
  () => import("@/components/CodingActivityInsightsCard")
);
const ProductiveHoursChart = lazy(
  () => import("@/components/ProductiveHoursWidget")
);
const PRMetricsChart = lazy(() => import("@/components/PRMetrics"));
const AchievementProgress = lazy(
  () => import("@/components/GitHubAchievementProgress"),
  false
);

/** Labelled region and error boundary always; mount-on-scroll for widgets below the fold. */
function Slot({
  id,
  title,
  deferred,
  children,
}: {
  id: string;
  title: string;
  deferred: boolean;
  children: ReactNode;
}) {
  const body = <WidgetErrorBoundary>{children}</WidgetErrorBoundary>;
  return (
    <WidgetRegion widgetId={id} title={title}>
      {deferred ? (
        <LazyWidget fallback={<Skeleton tall />}>{body}</LazyWidget>
      ) : (
        body
      )}
    </WidgetRegion>
  );
}

const slot = (
  id: string,
  title: string,
  render: () => ReactNode,
  deferred = false,
  titleKey?: string,
  namespace = "activity"
) => {
  const Widget = () => {
    let resolvedTitle = title;
    try {
      const t = useTranslations(namespace);
      if (titleKey && t.has(titleKey as any)) {
        resolvedTitle = t(titleKey as any);
      }
    } catch {
      // Fall back safely to default title
    }
    return (
      <Slot id={id} title={resolvedTitle} deferred={deferred}>
        {render()}
      </Slot>
    );
  };
  Widget.displayName = title.replace(/[^A-Za-z]/g, "");
  return Widget;
};

// Overview / activity
export const ContributionGraph = slot(
  "contribution-graph",
  "Contribution Graph",
  () => <ContributionGraphChart />,
  false,
  "widgets.contributionGraph",
  "hq"
);
export const ContributionHeatmap = slot(
  "contribution-heatmap",
  "Contribution Heatmap",
  () => <ContributionHeatmapChart />,
  false,
  "widgets.contributionHeatmap.regionTitle"
);
export const WeeklySummary = slot(
  "weekly-summary",
  "Weekly Summary",
  () => <WeeklySummaryCard />,
  false,
  "widgets.weeklySummary.regionTitle"
);
export const PersonalRecords = slot(
  "personal-records",
  "Personal Records",
  () => <PersonalRecordsWidget />,
  true,
  "widgets.personalRecords",
  "hq"
);
export const AIMentor = slot(
  "ai-mentor",
  "AI Mentor",
  () => <AIMentorWidget />,
  true,
  "title",
  "aiMentorWidget"
);
export const StreakTracker = slot(
  "streak-tracker",
  "Streak Tracker",
  () => <StreakTrackerWidget />,
  false,
  "widgets.streakTracker.regionTitle"
);
export const ConsistencyScore = slot(
  "consistency-score",
  "Consistency Score",
  () => <ConsistencyScoreWidget />,
  true,
  "widgets.consistencyScore.regionTitle"
);
export const CodingActivityInsights = slot(
  "coding-activity-insights",
  "Coding Activity Insights",
  () => <CodingActivityInsightsCard />,
  true,
  "widgets.codingActivityInsights.regionTitle"
);
export const ProductiveHours = slot(
  "productive-hours",
  "Productive Hours",
  () => <ProductiveHoursChart />,
  true,
  "widgets.productiveHours.regionTitle"
);

// Pull requests
export const PRMetrics = slot(
  "pr-metrics",
  "PR Metrics",
  () => <PRMetricsChart />,
  false,
  "widgets.prMetrics",
  "hq"
);
export const IssueMetrics = slot(
  "issue-metrics",
  "Issue Metrics",
  () => <IssueMetricsWidget />,
  true,
  "widgets.issueMetrics",
  "hq"
);
export const CIAnalytics = slot(
  "ci-analytics",
  "CI Analytics",
  () => <CIAnalyticsWidget />,
  true,
  "widgets.ciAnalytics",
  "hq"
);

// Repositories
export const RepoAnalytics = slot(
  "repo-analytics",
  "Repository Analytics",
  () => <RepoAnalyticsExplorer />,
  false,
  "widgets.repoAnalytics",
  "hq"
);
export const TopRepos = slot(
  "top-repos",
  "Top Repositories",
  () => <TopReposWidget />,
  true,
  "widgets.topRepos",
  "hq"
);
export const PinnedRepos = slot(
  "pinned-repos",
  "Pinned Repositories",
  () => <PinnedReposWidget />,
  true,
  "widgets.pinnedRepos",
  "hq"
);
export const InactiveRepos = slot(
  "inactive-repos",
  "Inactive Repositories",
  () => <InactiveRepositoriesCard />,
  true,
  "widgets.inactiveRepos",
  "hq"
);
export const LanguageBreakdown = slot(
  "language-breakdown",
  "Language Breakdown",
  () => <LanguageBreakdownWidget />,
  true,
  "languageBreakdown.title",
  "dashboard"
);
export const RepoContributionDistribution = slot(
  "repo-contribution-distribution",
  "Repository Contribution Distribution",
  () => <RepoContributionDistributionChart />,
  true,
  "widgets.repoDistribution",
  "hq"
);
export const DiffTrend = slot(
  "diff-trend",
  "Lines Changed",
  () => <DiffTrendChart />,
  true,
  "widgets.linesChanged",
  "hq"
);

// Goals
export const GoalTracker = slot(
  "goal-tracker",
  "Goal Tracker",
  () => <GoalTrackerWidget />,
  false,
  "widgets.goalTracker",
  "goals"
);
export const MilestonePlanner = slot(
  "milestone-planner",
  "Milestone Planner",
  () => <MilestonePlannerWidget />,
  true,
  "title",
  "milestonePlanner"
);
export const DailyNote = slot(
  "daily-note",
  "Daily Note",
  () => <DailyNoteWidget />,
  true,
  "widgets.dailyNote",
  "goals"
);
export const Achievements = slot(
  "achievements",
  "Achievements",
  () => <AchievementProgress />,
  true,
  "title",
  "achievementProgress"
);
