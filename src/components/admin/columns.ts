import type { Column, Sort } from "@/lib/admin/filters";

export const COLUMN_LABEL: Record<Column, string> = {
  status: "Status",
  rank: "Rank",
  score: "Score",
  tier: "Tier",
  level: "Level",
  commits: "Commits",
  rate: "Per active day",
  prs: "PRs",
  reviews: "Reviews",
  streak: "Streak",
  country: "Country",
  region: "State",
  city: "City",
  college: "College",
  joined: "Joined",
};

/** Columns you can sort by, and the direction each starts in. */
export const COLUMN_SORT: Partial<
  Record<Column, { sort: Sort; first: "asc" | "desc" }>
> = {
  rank: { sort: "rank", first: "asc" },
  score: { sort: "score", first: "desc" },
  level: { sort: "level", first: "desc" },
  commits: { sort: "commits", first: "desc" },
  rate: { sort: "rate", first: "desc" },
  prs: { sort: "prs", first: "desc" },
  reviews: { sort: "reviews", first: "desc" },
  streak: { sort: "streak", first: "desc" },
  joined: { sort: "joined", first: "desc" },
};

export const NUMBER_COLUMNS: ReadonlySet<Column> = new Set<Column>([
  "rank",
  "score",
  "level",
  "commits",
  "rate",
  "prs",
  "reviews",
  "streak",
]);
