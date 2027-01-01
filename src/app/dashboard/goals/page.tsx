import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import GoalsHero from "@/components/dashboard/goals/GoalsHero";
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

export default function GoalsPage() {
  return (
    <>
      <GoalsHero />
      <div className="dash-stack">
        <GoalTracker />
        <div className="dash-split">
          <TodayFocusHero />
          <DailyNote />
        </div>
        <MilestonePlanner />
        <Achievements />
      </div>
    </>
  );
}
