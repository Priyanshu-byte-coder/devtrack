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
import "@/components/repo-health/repo-health.css";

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
      {showHeading && <h3 className="nd-h3 mb-7">{t("breakdown.heading")}</h3>}

      <ul className="health-signals">
        {ORDER.map((key) => {
          const label = t(`breakdown.metrics.${key}.label`);

          if (missing.has(key)) {
            return (
              <li key={key}>
                <strong>{label}</strong>
                <span>{t("breakdown.notMeasured")}</span>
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
            <li
              key={key}
              style={{
                ["--tone" as string]: GRADE_COLOR[gradeForPercent(pct)],
              }}
            >
              <span>
                <strong>{label}</strong>
                <span
                  aria-label={t("breakdown.measuredValueAria", {
                    value: rawValue,
                  })}
                >
                  {rawValue}
                </span>
              </span>
              <span aria-label={t("breakdown.pointsAria", { earned, max })}>
                <b>{earned}</b>/{max}
              </span>
              <div
                className="dash-meter"
                role="progressbar"
                aria-label={label}
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span style={{ width: `${pct}%` }} />
              </div>
              {row.earned < row.maxScore && (
                <p>{t(`breakdown.metrics.${key}.tip`)}</p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="nd-note mt-7">{t("breakdown.footer")}</p>
    </section>
  );
}

export default memo(RepoHealthBreakdown);
