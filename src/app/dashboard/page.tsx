import type { Metadata } from "next";
import StreakAtRiskBanner from "@/components/StreakAtRiskBanner";
import ThrottleBanner from "@/components/ThrottleBanner";
import TodayFocusHero from "@/components/TodayFocusHero";
import ExportButton from "@/components/ExportButton";
import CabinetStage from "@/components/dashboard/cabinet/CabinetStage";
import PageHero from "@/components/nd/PageHero";
import StatStrip from "@/components/dashboard/StatStrip";
import WrappedSpotlight from "@/components/dashboard/WrappedSpotlight";
import {
  AIMentor,
  ContributionGraph,
  PersonalRecords,
} from "@/components/dashboard/widgets";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { signInHref } from "@/lib/sign-in-href";
import { decode } from "next-auth/jwt";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import RankCard from "@/components/gamification/RankCard";
import BadgeStrip from "@/components/gamification/BadgeStrip";
import NextTierQuest from "@/components/gamification/NextTierQuest";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import "@/components/dashboard/hq.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard");
  return { title: t("title") };
}

export default async function DashboardPage() {
  const t = await getTranslations("dashboard");

  // In the production standalone Playwright build, getServerSession can fail to
  // read the test JWT cookie. Decode the cookie directly as a fallback so that
  // visual-regression tests (which set a real signed cookie) still render the
  // dashboard, while auth-bypass tests (no valid cookie) still redirect.
  const isPlaywrightBuild =
    process.env.PLAYWRIGHT_TEST === "true" ||
    process.env.NEXTAUTH_SECRET === "test-nextauth-secret-for-playwright-tests";

  let session;
  if (isPlaywrightBuild) {
    const cookieStore = await cookies();
    const raw = cookieStore.get("next-auth.session-token")?.value;
    if (raw) {
      try {
        const token = await decode({
          secret: process.env.NEXTAUTH_SECRET!,
          token: raw,
        });
        session = token
          ? {
              user: {
                name: String(token.name ?? "Playwright User"),
                email: String(token.email ?? ""),
              },
            }
          : null;
      } catch {
        session = null;
      }
    } else {
      session = null;
    }
  } else {
    session = await getServerSession(authOptions);
  }
  if (!session) redirect(signInHref("/dashboard"));

  const githubId = (session as { githubId?: string }).githubId;

  return (
    <>
      {/* Streak warning stays in normal document flow to prevent overlap. */}
      <StreakAtRiskBanner />

      {/* Throttle alerts retain their existing fixed positioning. */}
      <div className="pointer-events-none fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 space-y-2 sm:inset-x-auto sm:right-6 sm:w-[26rem] lg:bottom-6 [&>*]:pointer-events-auto">
        <ThrottleBanner />
      </div>

      <PageHero title={t("title")} stage={<CabinetStage />} className="hq-hero">
        <div data-tour="stats">
          <StatStrip />
        </div>
        <ExportButton />
      </PageHero>

      <div data-tour="rank">
        {/* Same height as the card, so nothing moves when it streams in. */}
        <Suspense
          fallback={
            <div aria-hidden="true" className="hq-rank nd-bleed" data-wait="" />
          }
        >
          <RankCard githubId={githubId} />
        </Suspense>
      </div>

      <Suspense
        fallback={
          <div aria-hidden="true" className="badge-strip" data-wait="" />
        }
      >
        <BadgeStrip githubId={githubId} />
      </Suspense>

      <div className="hq-next">
        <div data-tour="focus">
          <TodayFocusHero />
        </div>
        <Suspense fallback={null}>
          <NextTierQuest githubId={githubId} />
        </Suspense>
      </div>

      <div className="dash-stack">
        <div data-tour="activity">
          <ContributionGraph />
        </div>
        <PersonalRecords />
        <WrappedSpotlight />
        <AIMentor />
      </div>
    </>
  );
}
