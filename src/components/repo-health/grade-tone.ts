import type { RepoHealthScore } from "@/types/repo-health";

type Grade = RepoHealthScore["grade"];

/**
 * Theme colours for the three health grades, shared by every repo-health
 * view so a grade reads the same everywhere (the dashboard badge, the list
 * card, the gauge and the breakdown bars). They use the semantic tokens, not
 * the accent, which is blue in some themes.
 */
export const GRADE_COLOR: Record<Grade, string> = {
  green: "var(--success)",
  yellow: "var(--warning)",
  red: "var(--destructive)",
};

export const GRADE_TEXT: Record<Grade, string> = {
  green: "text-[var(--success)]",
  yellow: "text-[var(--warning)]",
  red: "text-[var(--destructive)]",
};

/** Named colours, so the opacity modifiers emit CSS on Tailwind 3. */
export const GRADE_BADGE: Record<Grade, string> = {
  green: "border-success/40 bg-success/15 text-[var(--success)]",
  yellow: "border-warning/40 bg-warning/15 text-[var(--warning)]",
  red: "border-destructive/40 bg-destructive/15 text-[var(--destructive)]",
};

/** The grade a sub-score would get on its own, for its bar colour. */
export function gradeForPercent(pct: number): Grade {
  if (pct >= 70) return "green";
  if (pct >= 40) return "yellow";
  return "red";
}
