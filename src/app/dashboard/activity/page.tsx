import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import CampfireStage from "@/components/dashboard/campfire/CampfireStage";
import PageHero from "@/components/nd/PageHero";
import {
  CodingActivityInsights,
  ConsistencyScore,
  ContributionHeatmap,
  ProductiveHours,
  StreakTracker,
  WeeklySummary,
} from "@/components/dashboard/widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("activity");
  return { title: t("title") };
}

export default async function ActivityPage() {
  const t = await getTranslations("activity");

  return (
    <>
      <PageHero
        title={<span className="text-[var(--nav-c)]">{t("title")}</span>}
        stage={<CampfireStage />}
        compact
      >
        <nav aria-label={t("title")} className="nd-row">
          <a href="#contributions" className="nd-line nd-chip">
            {t("sections.contributions")}
          </a>
          <a
            href="#streaks"
            className="nd-line nd-chip ![--line:var(--c-orange)]"
          >
            {t("sections.streaksAndConsistency")}
          </a>
          <a href="#when" className="nd-line nd-chip ![--line:var(--c-green)]">
            {t("sections.whenYouCode")}
          </a>
        </nav>
      </PageHero>

      <div className="dash-stack">
        <div id="contributions">
          <ContributionHeatmap />
        </div>
        <div id="streaks">
          <StreakTracker />
        </div>
        <WeeklySummary />
        <ConsistencyScore />
        <div id="when">
          <ProductiveHours />
        </div>
        <CodingActivityInsights />
      </div>
    </>
  );
}
