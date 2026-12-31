import type { RepoHealthScore } from "@/types/repo-health";

type Grade = RepoHealthScore["grade"];

/**
 * Theme colours for the three health grades, shared by every repo-health
 * view so a grade reads the same everywhere (the dashboard badge, the list
 * card, the gauge and the breakdown bars). Text in one of them needs --text-l.
 */
export const GRADE_COLOR: Record<Grade, string> = {
  green: "var(--c-green)",
  yellow: "var(--c-gold)",
  red: "#ff7d8c",
};

/** The grade a sub-score would get on its own, for its bar colour. */
export function gradeForPercent(pct: number): Grade {
  if (pct >= 70) return "green";
  if (pct >= 40) return "yellow";
  return "red";
}
