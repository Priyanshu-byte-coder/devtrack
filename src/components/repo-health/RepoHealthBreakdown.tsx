"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { RepoHealthSignals } from "@/types/repo-health";
import {
  buildBreakdown,
  type BreakdownMetricKey,
  type BreakdownRow,
} from "@/lib/repo-health-insights";
import {
  GRADE_COLOR,
  gradeForPercent,
} from "@/components/repo-health/grade-tone";
import { hudLabelClass } from "@/components/ui/arcade";

interface Props {
  signals: RepoHealthSignals;
  /** Off inside the dashboard panel, whose dialog title already says it. */
  showHeading?: boolean;
}

/** Rows buildBreakdown leaves out when there is no data for them. */
function unmeasuredKeys(signals: RepoHealthSignals): BreakdownMetricKey[] {
  const keys: BreakdownMetricKey[] = [];
  if (signals.prMergeRate === null) keys.push("prMergeRate");
  if (signals.avgPrOpenTimeHours === null) keys.push("prTurnaround");
  return keys;
}

const ORDER: BreakdownMetricKey[] = [
  "commitFrequency",
  "prMergeRate",
  "prTurnaround",
  "openIssues",
  "recentActivity",
];

/**
 * Breakdown of the health score by dimension. The points come from the same
 * functions as the score itself, so the explorer and the dashboard panel
 * always agree with each other and with the number on the gauge.
 *
 * Each measured row shows the metric, its raw value, the points earned out
 * of the points available, a bar, and the target when it is not met. A
 * dimension with no data is listed as not measured.
 */
function RepoHealthBreakdown({ signals, showHeading = true }: Props) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const numberFormatter = new Intl.NumberFormat(locale);
  const rows = buildBreakdown(signals);
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const missing = new Set(unmeasuredKeys(signals));

  const getLocalizedRawValue = (row: BreakdownRow): string => {
    if (!row.key || row.rawSignal === undefined) return row.rawValue;
    switch (row.key) {
      case "commitFrequency": {
        const count = row.rawSignal;
        return t(
          count === 1
            ? "breakdown.metrics.commitFrequency.rawSingular"
            : "breakdown.metrics.commitFrequency.rawPlural",
          { count: numberFormatter.format(count) }
        );
      }
      case "prMergeRate":
        return `${numberFormatter.format(Math.round(row.rawSignal * 100))}%`;
      case "prTurnaround": {
        const hours = row.rawSignal;
        if (hours === 0) return t("breakdown.metrics.prTurnaround.noPrs");
        return t("breakdown.metrics.prTurnaround.hoursAvg", {
          hours: numberFormatter.format(Math.round(hours)),
        });
      }
      case "openIssues": {
        const count = row.rawSignal;
        return t(
          count === 1
            ? "breakdown.metrics.openIssues.rawSingular"
            : "breakdown.metrics.openIssues.rawPlural",
          { count: numberFormatter.format(count) }
        );
      }
      case "recentActivity": {
        const days = row.rawSignal;
        if (days >= 9999) return t("breakdown.metrics.recentActivity.unknown");
        if (days === 0) return t("breakdown.metrics.recentActivity.today");
        return t("breakdown.metrics.recentActivity.daysAgo", {
          days: numberFormatter.format(days),
        });
      }
      default:
        return row.rawValue;
    }
  };

  return (
    <section aria-label={t("breakdown.sectionAria")}>
      {showHeading && (
        <h3 className={`mb-4 ${hudLabelClass}`}>{t("breakdown.heading")}</h3>
      )}

      <ul className="space-y-4">
        {ORDER.map((key) => {
          const label = t(`breakdown.metrics.${key}.label`);

          if (missing.has(key)) {
            return (
              <li
                key={key}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
              >
                <span className="font-medium text-[var(--card-foreground)]">
                  {label}
                </span>
                <span className="text-[var(--muted-foreground)]">
                  {t("breakdown.notMeasured")}
                </span>
              </li>
            );
          }

          const row = byKey.get(key);
          if (!row) return null;
          const pct = Math.round((row.earned / row.maxScore) * 100);
          const rawValue = getLocalizedRawValue(row);
          const earned = numberFormatter.format(row.earned);
          const max = numberFormatter.format(row.maxScore);

          return (
            <li key={key}>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                <span className="font-medium text-[var(--card-foreground)]">
                  {label}
                </span>
                <span className="flex items-center gap-2 tabular-nums text-[var(--muted-foreground)]">
                  <span
                    className="bg-[var(--control)] px-1.5 py-0.5"
                    aria-label={t("breakdown.measuredValueAria", {
                      value: rawValue,
                    })}
                  >
                    {rawValue}
                  </span>
                  <span aria-label={t("breakdown.pointsAria", { earned, max })}>
                    <span className="font-semibold text-[var(--card-foreground)]">
                      {earned}
                    </span>
                    /{max}
                  </span>
                </span>
              </div>

              <div
                className="h-1.5 w-full overflow-hidden bg-[var(--border)]"
                role="progressbar"
                aria-label={label}
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: GRADE_COLOR[gradeForPercent(pct)],
                  }}
                />
              </div>

              {row.earned < row.maxScore && (
                <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                  {t(`breakdown.metrics.${key}.tip`)}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted-foreground)]">
        {t("breakdown.footer")}
      </p>
    </section>
  );
}

export default memo(RepoHealthBreakdown);
