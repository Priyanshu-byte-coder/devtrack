"use client";

import { useLocale, useTranslations } from "next-intl";
import Facts from "@/components/dashboard/Facts";
import type { ContributionScores } from "@/types/cv-types";

/** The six numbers the resume is built on. */
export default function ContributionStats({
  scores,
}: {
  scores: ContributionScores;
}) {
  const t = useTranslations("careerIntelligence.stats");
  const format = new Intl.NumberFormat(useLocale());

  const stats = [
    ["prsMerged", scores.totalPRsMerged, "var(--c-purple)"],
    ["repositories", scores.totalReposContributed, "#5b95ff"],
    ["languages", scores.topLanguages.length, "var(--c-cyan)"],
    ["linesAdded", scores.totalAdditions, "var(--c-green)"],
    ["linesRemoved", scores.totalDeletions, "var(--c-red)"],
    ["reviews", scores.totalReviews, "var(--c-orange)"],
  ] as const;

  return (
    <Facts
      facts={stats.map(([key, value, color]) => ({
        label: t(key),
        value: format.format(value),
        color,
      }))}
    />
  );
}
