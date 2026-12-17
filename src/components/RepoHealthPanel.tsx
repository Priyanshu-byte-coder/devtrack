"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import type { RepoHealthScore } from "@/types/repo-health";
interface Props {
  health: RepoHealthScore;
  isOpen: boolean;
  onClose: () => void;
}

function ScoreBar({ score, maxScore }: { score: number; maxScore: number }) {
  const pct = Math.round((score / maxScore) * 100);
  const color =
    pct >= 70
      ? "bg-[var(--accent)]"
      : pct >= 40
        ? "bg-[var(--warning)]"
        : "bg-[var(--destructive)]";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control)]">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${color}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export default function RepoHealthPanel({ health, isOpen, onClose }: Props) {
  const t = useTranslations("repositories");
  const tHealth = useTranslations("repoHealth");
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handler);

    return () => {
      document.removeEventListener("keydown", handler);
    };
  }, [onClose]);

  if (!isOpen) return null;
  const s = health.signals;
  const shortName = health.repo.split("/")[1] ?? health.repo;

  const commitScore = Math.min(20, Math.round((s.commitFrequency / 10) * 20));
  // No PR opened means no merge rate: shown as not measured, not as 0/20.
  const prScore =
    s.prMergeRate === null
      ? null
      : Math.min(20, Math.round(s.prMergeRate * 25));
  // No closed PR means no turnaround: shown as not measured, not as 20/20.
  const prTimeScore =
    s.avgPrOpenTimeHours === null
      ? null
      : Math.max(0, Math.round(20 - (s.avgPrOpenTimeHours / 168) * 20));
  const issueScore = Math.max(0, Math.round(20 - s.openIssuesCount * 2));
  const recencyScore = Math.max(
    0,
    Math.round(20 - (s.daysSinceLastCommit / 30) * 20)
  );

  const contributorScore =
    s.contributorCount === null
      ? null
      : Math.min(20, Math.round((s.contributorCount / 10) * 20));

  const docsScore =
    s.documentationScore === null
      ? null
      : Math.round((s.documentationScore / 100) * 20);

  const dimensions = [
    {
      label: t("healthPanel.dimensions.commits.label"),
      score: commitScore,
      tip:
        commitScore < 10
          ? t("healthPanel.dimensions.commits.lowTip")
          : t("healthPanel.dimensions.commits.goodTip"),
    },
    {
      label: tHealth("breakdown.metrics.prMergeRate.label"),
      score: prScore,
      tip:
        prScore === null
          ? null
          : prScore < 10
            ? t("healthPanel.dimensions.prs.lowTip")
            : t("healthPanel.dimensions.prs.goodTip"),
    },
    {
      label: tHealth("breakdown.metrics.prTurnaround.label"),
      score: prTimeScore,
      tip:
        prTimeScore === null
          ? null
          : prTimeScore < 10
            ? t("healthPanel.dimensions.prTime.lowTip")
            : t("healthPanel.dimensions.prTime.goodTip"),
    },
    {
      label: t("healthPanel.dimensions.issues.label"),
      score: issueScore,
      tip:
        issueScore < 10
          ? t("healthPanel.dimensions.issues.lowTip")
          : t("healthPanel.dimensions.issues.goodTip"),
    },
    {
      label: tHealth("breakdown.metrics.recentActivity.label"),
      score: recencyScore,
      tip:
        recencyScore < 10
          ? t("healthPanel.dimensions.recency.lowTip", {
              days: s.daysSinceLastCommit,
            })
          : t("healthPanel.dimensions.recency.goodTip"),
    },
    {
      label: t("healthPanel.dimensions.contributors.label"),
      score: contributorScore,
      tip:
        contributorScore === null
          ? null
          : contributorScore < 10
            ? t("healthPanel.dimensions.contributors.lowTip")
            : t("healthPanel.dimensions.contributors.goodTip"),
    },

    {
      label: t("healthPanel.dimensions.documentation.label"),
      score: docsScore,
      tip:
        docsScore === null
          ? null
          : docsScore < 10
            ? t("healthPanel.dimensions.documentation.lowTip")
            : t("healthPanel.dimensions.documentation.goodTip"),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="health-panel-title"
    >
      <div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2
              id="health-panel-title"
              className="text-base font-semibold text-[var(--card-foreground)]"
            >
              {t("healthPanel.title")}
            </h2>
            <p className="text-sm text-[var(--muted-foreground)]">
              {shortName}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-2xl font-bold ${health.grade === "green" ? "text-[var(--accent)]" : health.grade === "yellow" ? "text-[var(--warning,#ca8a04)]" : "text-[var(--destructive)]"}`}
            >
              {health.score}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--control)] transition-[background-color,opacity,transform] hover:opacity-90 active:scale-95"
              aria-label={t("healthPanel.closePanel")}
            >
              ✕
            </button>
          </div>
        </div>
        {s.prStatsSampled && (
          <p className="mb-4 text-xs text-[var(--muted-foreground)]">
            {tHealth("prStatsSampled")}
          </p>
        )}
        {s.prStatsIncomplete && (
          <p className="mb-4 text-xs text-[var(--muted-foreground)]">
            {tHealth("prStatsIncomplete")}
          </p>
        )}
        <div className="space-y-4">
          {dimensions.map((dim) => (
            <div key={dim.label}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="text-[var(--card-foreground)]">
                  {dim.label}
                </span>
                <span className="text-[var(--muted-foreground)] tabular-nums">
                  {dim.score === null
                    ? t("healthPanel.notMeasured")
                    : `${dim.score}/20`}
                </span>
              </div>
              {dim.score !== null && (
                <ScoreBar score={dim.score} maxScore={20} />
              )}
              {dim.score !== null && dim.score < 20 && dim.tip && (
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {dim.tip}
                </p>
              )}
            </div>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <p className="text-xs text-[var(--muted-foreground)]">
            {t("healthPanel.footer")}
          </p>
          <a
            href={`/dashboard/repo-health`}
            className="shrink-0 text-xs font-medium text-[var(--accent)] hover:underline underline-offset-2"
          >
            {t("healthPanel.fullAnalysis")}
          </a>
        </div>
      </div>
    </div>
  );
}
