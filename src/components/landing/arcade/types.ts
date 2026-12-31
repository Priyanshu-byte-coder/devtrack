import type { Tier } from "@/lib/gamification/scoring";
import { signInHref } from "@/lib/sign-in-href";

export type RepoStats = {
  stars: number;
  forks: number;
  openIssues: number;
  contributorCount: number;
  goodFirstIssues: number;
  contributors: Array<{
    login: string;
    avatar_url: string;
    html_url: string;
    isSponsor?: boolean;
  }>;
  totalCommits: number;
  mergedPRs: number;
};

/** One row of the landing page's hi-score table. */
export interface LandingLeader {
  username: string;
  scoreV2: number;
  tier: Tier;
  streak: number;
}

/** The hi-score table's data: the top five and how many players are ranked. */
export interface LandingBoard {
  leaders: LandingLeader[];
  playerCount: number;
  /** The leaderboard failed or timed out, so the counts above aren't real. */
  unavailable?: boolean;
}

export const SIGN_IN_HREF = signInHref("/dashboard");
export const REPO_URL = "https://github.com/Priyanshu-byte-coder/devtrack";

/** Fired on window when the hero's lookup opens a player; the first pixel cheers. */
export const SCORE_EVENT = "devtrack:score";
