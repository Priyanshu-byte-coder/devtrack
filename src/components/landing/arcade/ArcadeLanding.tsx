import { JsonLd } from "@/lib/seo/json-ld";
import Hero from "./Hero";
import { DuelInvite, TierLadder, YearInSquares } from "./Gameplay";
import { Leaders } from "./HiScoreBoard";
import { FlexBadges, PowerUps } from "./Flex";
import { CoOp, Continue, Faq, faqJsonLd } from "./Community";
import LandingStage from "./LandingStage";
import type { LandingBoard, RepoStats } from "./types";
import "./landing.css";

/**
 * The landing page: one fixed 3D stage (LandingStage) behind ordinary
 * server-rendered sections. Each section names the object it wants in
 * `data-scene`, and Bit's remark in `data-line`; the stage reads both from
 * the page. Without the stage (no WebGL, data saver, automated browsers) the
 * same sections lay out as a normal page.
 *
 * The live data arrives as promises, so the page streams at once and the
 * scores and repository numbers fill in when they're ready.
 */
export default function ArcadeLanding({
  repoStats,
  board,
}: {
  repoStats: Promise<RepoStats>;
  board: Promise<LandingBoard>;
}) {
  return (
    <main className="nd lp">
      <JsonLd data={faqJsonLd()} />
      <LandingStage />
      <Hero />
      <YearInSquares />
      <TierLadder />
      <DuelInvite />
      <Leaders board={board} />
      <PowerUps />
      <FlexBadges />
      <CoOp stats={repoStats} />
      <Faq />
      <Continue />
    </main>
  );
}
