"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { RepoHealthScore } from "@/types/repo-health";
import { gradeLetter } from "@/lib/repo-health-insights";
import { GRADE_BADGE, GRADE_COLOR } from "@/components/repo-health/grade-tone";
import { cn } from "@/lib/utils";

interface Props {
  health: RepoHealthScore;
  isSelected: boolean;
  onClick: () => void;
}

/**
 * Compact repo card used in the explorer's repo list.
 *
 * Displays the repository name, letter grade, numeric score, and a small
 * progress bar. Clicking selects the repo and shows the detailed breakdown.
 */
function RepoHealthCard({ health, isSelected, onClick }: Props) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const [owner, name] = health.repo.includes("/")
    ? health.repo.split("/", 2)
    : ["", health.repo];
  const letter = gradeLetter(health.score);
  const label = t(`grades.${health.grade}`);
  const formattedScore = new Intl.NumberFormat(locale).format(health.score);

  return (
    <button
      type="button"
      onClick={onClick}
      title={health.repo}
      className={cn(
        "block w-full border-2 p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
        isSelected
          ? "border-[var(--accent)] bg-accent/10"
          : "border-[var(--border)] bg-[var(--card)] hover:border-accent/50"
      )}
      aria-pressed={isSelected}
      aria-label={t("card.selectAria", {
        repo: health.repo,
        score: formattedScore,
        label,
      })}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-[var(--card-foreground)]">
          {name}
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center border px-2 py-0.5 font-pixel text-xs",
            GRADE_BADGE[health.grade] ?? GRADE_BADGE.red
          )}
          aria-hidden="true"
        >
          {letter}
        </span>
      </span>

      <span className="mt-1 flex items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
        <span className="min-w-0 truncate">{owner}</span>
        <span className="shrink-0 tabular-nums">
          {formattedScore} {t("card.points")}
        </span>
      </span>

      <span
        className="mt-2 block h-1 overflow-hidden bg-[var(--border)]"
        aria-hidden="true"
      >
        <span
          className="block h-full"
          style={{
            width: `${Math.max(0, Math.min(100, health.score))}%`,
            backgroundColor: GRADE_COLOR[health.grade] ?? GRADE_COLOR.red,
          }}
        />
      </span>
    </button>
  );
}

export default memo(RepoHealthCard);
