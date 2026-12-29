import type { Building } from "@/components/city/draw";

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

/** One of the landing page's top ten. */
export interface LandingLeader {
  username: string;
  scoreV2: number;
}

/** The landing page's city: everyone in it, and the top ten. */
export interface LandingBoard {
  leaders: LandingLeader[];
  /** Best first, as many as the city has room for. */
  buildings: Building[];
  playerCount: number;
  /** The leaderboard failed or timed out, so the counts above aren't real. */
  unavailable?: boolean;
}

export const SIGN_IN_HREF = "/api/auth/signin/github?callbackUrl=/dashboard";
export const REPO_URL = "https://github.com/Priyanshu-byte-coder/devtrack";
