import { Suspense } from "react";
import { JsonLd } from "@/lib/seo/json-ld";
import type { LandingBoard, RepoStats } from "../arcade/types";
import { HiScores } from "./Board";
import { CoOp, Continue, Faq, faqJsonLd } from "./Community";
import Hero from "./Hero";
import { Badges, Features, HowItWorks, Tiers } from "./Sections";
import css from "./landing.module.css";

const NO_REPO_STATS: RepoStats = {
  stars: 0,
  forks: 0,
  openIssues: 0,
  contributorCount: 0,
  goodFirstIssues: 0,
  contributors: [],
  totalCommits: 0,
  mergedPRs: 0,
};

async function LiveCoOp({ stats }: { stats: Promise<RepoStats> }) {
  return <CoOp stats={await stats} />;
}

/**
 * The landing page, in the night look. Every section is rendered on the
 * server; only the two lookups run in the browser. The live data arrives as
 * promises, so the page streams at once and the hi-scores and repository
 * numbers fill in when they're ready.
 */
export default function Landing({
  repoStats,
  board,
}: {
  repoStats: Promise<RepoStats>;
  board: Promise<LandingBoard>;
}) {
  return (
    <div className={css.landing}>
      <JsonLd data={faqJsonLd()} />
      <Hero board={board} />
      <HiScores board={board} />
      <HowItWorks />
      <Tiers />
      <Badges />
      <Features />
      <Suspense fallback={<CoOp stats={NO_REPO_STATS} />}>
        <LiveCoOp stats={repoStats} />
      </Suspense>
      <Faq />
      <Continue />
    </div>
  );
}
