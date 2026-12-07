import type { Tier } from "@/lib/gamification/scoring";

export interface PlaywrightPlayerFixture {
  id: string;
  rank: number;
  previousRank: number | null;
  username: string;
  streak: number;
  commits: number;
  prs: number;
  isSponsor: boolean;
  scoreV2: number;
  tier: Tier;
  xp: number;
  level: number;
  bestTier: Tier;
  bestRank: number;
}

/**
 * Deterministic leaderboard members used in Playwright E2E, visual-regression,
 * and `pnpm dev:demo` runs. Keeping leaderboard rows, progress, rank badges,
 * and public profiles backed by this list prevents cross-page rank/tier drift.
 */
export const PLAYWRIGHT_PLAYERS: readonly PlaywrightPlayerFixture[] = [
  {
    id: "fixture-1",
    rank: 1,
    previousRank: 3,
    username: "playwright-user",
    streak: 42,
    commits: 1284,
    prs: 96,
    isSponsor: true,
    scoreV2: 929,
    tier: "legend",
    xp: 39185,
    level: 54,
    bestTier: "legend",
    bestRank: 1,
  },
  {
    id: "fixture-2",
    rank: 2,
    previousRank: 4,
    username: "octocat",
    streak: 31,
    commits: 980,
    prs: 74,
    isSponsor: false,
    scoreV2: 794,
    tier: "diamond",
    xp: 11720,
    level: 24,
    bestTier: "diamond",
    bestRank: 2,
  },
  {
    id: "fixture-3",
    rank: 3,
    previousRank: 2,
    username: "a-very-long-github-username-here",
    streak: 27,
    commits: 845,
    prs: 61,
    isSponsor: false,
    scoreV2: 710,
    tier: "platinum",
    xp: 8660,
    level: 20,
    bestTier: "diamond",
    bestRank: 2,
  },
  {
    id: "fixture-4",
    rank: 4,
    previousRank: 4,
    username: "dev-three",
    streak: 18,
    commits: 612,
    prs: 44,
    isSponsor: false,
    scoreV2: 512,
    tier: "gold",
    xp: 2460,
    level: 9,
    bestTier: "gold",
    bestRank: 4,
  },
  {
    id: "fixture-5",
    rank: 5,
    previousRank: null,
    username: "dev-four",
    streak: 12,
    commits: 403,
    prs: 29,
    isSponsor: false,
    scoreV2: 265,
    tier: "silver",
    xp: 880,
    level: 5,
    bestTier: "silver",
    bestRank: 5,
  },
];

export function findPlaywrightPlayer(
  login: string
): PlaywrightPlayerFixture | undefined {
  const key = login.toLowerCase();
  return PLAYWRIGHT_PLAYERS.find(
    (player) => player.username.toLowerCase() === key
  );
}
