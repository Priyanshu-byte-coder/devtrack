import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageHeader, { SectionTitle } from "@/components/shell/PageHeader";
import TodayFocusHero from "@/components/TodayFocusHero";
import {
  Achievements,
  DailyNote,
  GoalTracker,
  MilestonePlanner,
} from "@/components/dashboard/widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("goals");
  return { title: t("title") };
}

export default async function GoalsPage() {
  const t = await getTranslations("goals");

  return (
    <>
      <PageHeader title={t("title")} description={t("pageDescription")} />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <GoalTracker />
        </div>
        <div className="min-w-0 space-y-4">
          <TodayFocusHero />
          <DailyNote />
        </div>
      </div>

      <SectionTitle>{t("milestonesSectionTitle")}</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-2">
        <MilestonePlanner />
        <Achievements />
      </div>
    </>
  );
}
