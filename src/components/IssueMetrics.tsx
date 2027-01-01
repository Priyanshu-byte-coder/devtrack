"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import Facts, { type Fact } from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { ShownError, shownMessage } from "@/lib/shown-error";

interface IssueData {
  opened: number;
  closed: number;
  currentlyOpen: number;
  avgCloseTimeDays: number;
  trend: number;
  trendAvailable?: boolean;
  mostActiveRepo: string | null;
  complete?: boolean;
}

export default function IssueMetrics() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("pullRequests");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const [metrics, setMetrics] = useState<IssueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = useCallback(() => {
    setLoading(true);
    setError(null);

    const url =
      selectedAccount !== null
        ? `/api/metrics/issues?accountId=${encodeURIComponent(selectedAccount)}`
        : "/api/metrics/issues";

    fetch(url)
      .then(async (r) => {
        // A rate-limited or failed response is JSON too; rendering it showed
        // "undefined" and "NaN fewer than last month".
        if (r.status === 429) throw new ShownError(t("errors.rateLimited"));
        const data = (await r.json()) as Partial<IssueData>;
        if (!r.ok || typeof data.opened !== "number") throw new Error();
        return data as IssueData;
      })
      .then((data) => setMetrics(data))
      .catch((e: unknown) =>
        setError(shownMessage(e, t("issueAnalytics.loadError")))
      )
      .finally(() => setLoading(false));
  }, [selectedAccount, t]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  const trendLabel =
    metrics &&
    metrics.trendAvailable !== false &&
    Number.isFinite(metrics.trend) &&
    metrics.trend !== 0
      ? metrics.trend > 0
        ? t("issueAnalytics.trendMore", {
            count: numberFormat.format(metrics.trend),
          })
        : t("issueAnalytics.trendFewer", {
            count: numberFormat.format(Math.abs(metrics.trend)),
          })
      : null;

  const stats: Fact[] = metrics
    ? [
        {
          label: t("issueAnalytics.tiles.opened"),
          value: numberFormat.format(metrics.opened),
          color: "var(--c-cyan)",
          note: trendLabel && (
            <span
              className={
                metrics.trend > 0
                  ? "text-[var(--success)]"
                  : "text-[var(--destructive)]"
              }
            >
              {trendLabel}
            </span>
          ),
        },
        {
          label: t("issueAnalytics.tiles.closed"),
          value: numberFormat.format(metrics.closed),
          color: "var(--c-green)",
        },
        {
          label: t("issueAnalytics.tiles.stillOpen"),
          value: numberFormat.format(metrics.currentlyOpen),
          color: "var(--c-orange)",
        },
        {
          label: t("issueAnalytics.tiles.avgCloseTime"),
          // With nothing closed there is no close time to average.
          value:
            metrics.closed > 0
              ? t("units.daysShort", {
                  count: numberFormat.format(metrics.avgCloseTimeDays ?? 0),
                })
              : "—",
        },
        {
          label: t("issueAnalytics.mostActiveRepo"),
          value: metrics.mostActiveRepo ?? "—",
        },
      ]
    : [];

  const hasNoIssueData =
    !!metrics &&
    metrics.opened === 0 &&
    metrics.closed === 0 &&
    metrics.currentlyOpen === 0 &&
    metrics.avgCloseTimeDays === 0 &&
    metrics.mostActiveRepo === null;

  return (
    <Widget title={t("issueAnalytics.title")} tone="var(--c-gold)">
      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("issueAnalytics.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-28" />
        </div>
      ) : error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={fetchMetrics}
              className="nd-line nd-chip"
            >
              {t("errors.tryAgain")}
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : hasNoIssueData ? (
        <WidgetMessage
          action={
            <a
              href="https://github.com/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn nd-btn-alt"
              style={{ ["--line" as string]: "var(--c-gold)" }}
            >
              {t("issueAnalytics.exploreIssues")}
            </a>
          }
        >
          <h3 className="nd-h3">{t("issueAnalytics.emptyTitle")}</h3>
          <p className="mt-2">{t("issueAnalytics.emptyText")}</p>
        </WidgetMessage>
      ) : (
        <>
          <Facts facts={stats} />
          {metrics?.complete === false && (
            <p role="status" className="nd-note mt-6">
              {t("issueAnalytics.partialResults")}
            </p>
          )}
        </>
      )}
    </Widget>
  );
}
