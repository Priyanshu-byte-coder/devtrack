import type { WrappedStats } from "@/lib/wrapped";

/** A recap with nothing in it but the year, for a stage without a player. */
export const blankYear = (year: number): WrappedStats => ({
  year,
  username: "",
  totalCommits: 0,
  activeDays: 0,
  longestStreak: 0,
  mostProductiveMonth: { name: "", commits: 0 },
  topLanguages: [],
  prsMerged: 0,
  mostContributedRepo: { name: "", commits: 0 },
  peakCodingHour: { hour: null, label: "", commits: 0 },
  personality: { id: "", name: "", icon: "", description: "", reason: "" },
  generatedAt: "",
  partial: false,
});
