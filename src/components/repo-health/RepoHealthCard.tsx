"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { RepoHealthScore } from "@/types/repo-health";
import { gradeLetter } from "@/lib/repo-health-insights";
import { GRADE_COLOR } from "@/components/repo-health/grade-tone";
import { Hearts } from "@/components/repo-health/Heart";

interface Props {
  health: RepoHealthScore;
  isSelected: boolean;
  onClick: () => void;
}

/** One repository in the list: its name, grade and five hearts. */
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
      className="health-row"
      style={{
        ["--tone" as string]: GRADE_COLOR[health.grade] ?? GRADE_COLOR.red,
      }}
      aria-pressed={isSelected}
      aria-label={t("card.selectAria", {
        repo: health.repo,
        score: formattedScore,
        label,
      })}
    >
      <strong>{name}</strong>
      <b aria-hidden="true">{letter}</b>
      <span className="min-w-0 break-words">
        {owner} · {formattedScore} {t("card.points")}
      </span>
      <Hearts score={health.score} />
    </button>
  );
}

export default memo(RepoHealthCard);
