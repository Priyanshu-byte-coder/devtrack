"use client";

export type MetricStatusFilter = "all" | "open" | "merged";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useAccount } from "@/components/AccountContext";
import { safeExternalHref } from "@/lib/safe-url";
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { pullScene } from "@/components/dashboard/pulls/pullScene";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/pulls/pulls.css";
import type { PullRequestRange, PullRequestSummary } from "@/lib/pull-requests";

const OPENED = "var(--c-cyan)";
const MERGED = "#c58bff";
const STALE = "var(--c-orange)";
const REVIEW_COLORS = {
  approved: "var(--c-green)",
  changesRequested: "var(--c-orange)",
  commented: "var(--c-blue)",
};

/** Format an elapsed duration using the active locale's unit conventions. */
export function formatDuration(hours: number | null, locale = "en"): string {
  if (hours === null || !Number.isFinite(hours)) return "—";
  const hourFormatter = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "hour",
    unitDisplay: "narrow",
    maximumFractionDigits: 0,
  });
  if (hours < 1) return `<${hourFormatter.format(1)}`;
  if (hours < 48) return hourFormatter.format(Math.round(hours));
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "day",
    unitDisplay: "narrow",
    maximumFractionDigits: 1,
  }).format(Math.round((hours / 24) * 10) / 10);
}

/** A ratio to one decimal ("1.5"), or two below 0.1 ("0.03"). */
function roundRatio(rate: number): number {
  const scale = rate < 0.1 ? 100 : 10;
  return Math.round(rate * scale) / scale;
}

function timeAgo(iso: string, locale: string): string {
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  );
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    -days,
    "day"
  );
}

function weekLabel(weekStart: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${weekStart}T00:00:00Z`));
}

function Part({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="dash-part">
      <div className="dash-part__head">
        <h3 className="nd-h3">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function WeeklyChart({
  weeks,
  filter = "all",
}: {
  weeks: PullRequestSummary["weeks"];
  filter?: MetricStatusFilter;
}) {
  const t = useTranslations("pullRequests");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const filterLabel =
    filter === "open"
      ? t("filters.open")
      : filter === "merged"
        ? t("filters.merged")
        : t("filters.all");
  const describeCounts = (week: PullRequestSummary["weeks"][number]) =>
    filter === "open"
      ? t("chart.weekCounts.opened", {
          opened: numberFormat.format(week.opened),
        })
      : filter === "merged"
        ? t("chart.weekCounts.merged", {
            merged: numberFormat.format(week.merged),
          })
        : t("chart.weekCounts.all", {
            opened: numberFormat.format(week.opened),
            merged: numberFormat.format(week.merged),
          });

  const series: Array<{
    key: "opened" | "merged";
    label: string;
    color: string;
  }> =
    filter === "open"
      ? [{ key: "opened", label: t("chart.opened"), color: OPENED }]
      : filter === "merged"
        ? [{ key: "merged", label: t("chart.merged"), color: MERGED }]
        : [
            { key: "opened", label: t("chart.opened"), color: OPENED },
            { key: "merged", label: t("chart.merged"), color: MERGED },
          ];

  const peak = Math.max(
    1,
    ...weeks.flatMap((w) =>
      filter === "open"
        ? [w.opened]
        : filter === "merged"
          ? [w.merged]
          : [w.opened, w.merged]
    )
  );

  return (
    <div>
      <div
        className="pulls-weeks"
        role="img"
        aria-label={t("accessibility.weeklyChart", {
          filter: filterLabel,
          weeks: weeks
            .map((w) =>
              t("chart.weekTitle", {
                date: weekLabel(w.weekStart, locale),
                summary: describeCounts(w),
              })
            )
            .join("; "),
        })}
      >
        {weeks.map((w) => (
          <div
            key={w.weekStart}
            title={t("chart.weekTitle", {
              date: weekLabel(w.weekStart, locale),
              summary: describeCounts(w),
            })}
          >
            {series.map(({ key, color }) => (
              <i
                key={key}
                data-none={w[key] > 0 ? undefined : ""}
                style={{
                  height: `${(w[key] / peak) * 100}%`,
                  ["--tone" as string]: color,
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="pulls-dates" aria-hidden="true">
        {weeks.map((w, i) => (
          <span key={w.weekStart}>
            {/* Every label on short ranges; every other one on 90 days. */}
            {weeks.length <= 6 || i % 2 === 0
              ? weekLabel(w.weekStart, locale)
              : ""}
          </span>
        ))}
      </div>
      <div className="pulls-key">
        {series.map(({ label, color }) => (
          <span key={label}>
            <i style={{ background: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-lg">{children}</p>;
}

export default function PRMetrics() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("pullRequests");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const [result, setResult] = useState<{
    scope: string;
    account: typeof selectedAccount;
    summary: PullRequestSummary | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const [range, setRange] = usePersistentState<PullRequestRange>(
    "devtrack:pr-metrics:range",
    "30d"
  );
  const [statusFilter, setStatusFilter] = useState<MetricStatusFilter>("all");
  const [staleDays, setStaleDays] = usePersistentState(
    "devtrack:pr-metrics:staleThreshold",
    14
  );
  const scope = JSON.stringify([selectedAccount, range]);

  const load = useCallback(
    async (refresh = false) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      setResult((previous) => ({
        scope,
        account: selectedAccount,
        summary:
          previous?.account === selectedAccount ? previous.summary : null,
        loading: true,
        error: null,
      }));

      const params = new URLSearchParams({ range });
      if (selectedAccount !== null) params.set("accountId", selectedAccount);
      try {
        const response = await fetch(`/api/metrics/prs?${params}`, {
          headers: refresh ? { "x-devtrack-cache-bypass": "1" } : undefined,
          signal: controller.signal,
        });
        if (response.status === 429) throw new Error(t("errors.rateLimited"));
        if (!response.ok) throw new Error(t("errors.loadFailed"));
        const data: { summary?: PullRequestSummary } = await response.json();
        if (!data.summary) throw new Error(t("errors.loadFailed"));

        if (controller.signal.aborted) return;
        setResult({
          scope,
          account: selectedAccount,
          summary: data.summary,
          loading: false,
          error: null,
        });
      } catch (cause) {
        if (controller.signal.aborted) return;
        const error =
          cause instanceof Error && cause.message === t("errors.rateLimited")
            ? cause.message
            : t("errors.loadFailed");
        setResult((previous) => ({
          scope,
          account: selectedAccount,
          summary:
            previous?.scope === scope && previous.summary?.range === range
              ? previous.summary
              : null,
          loading: false,
          error,
        }));
      }
    },
    [range, scope, selectedAccount, t]
  );

  useEffect(() => {
    void load();
    return () => activeRequest.current?.abort();
  }, [load]);

  const currentResult = result?.scope === scope ? result : null;
  const loading = currentResult?.loading ?? true;
  const s =
    loading && result?.account === selectedAccount
      ? result.summary
      : (currentResult?.summary ?? null);
  const rangeLabel = t("range.days", {
    count: numberFormat.format(Number((s?.range ?? range).replace("d", ""))),
  });
  const error = currentResult?.error ?? null;
  const reviewTotal = s
    ? s.reviews.approved + s.reviews.changesRequested + s.reviews.commented
    : 0;
  const reviewRatio =
    s && s.reviews.participationRate !== null
      ? roundRatio(s.reviews.participationRate)
      : null;
  pullScene.useShare(s);
  const repoPeak = s ? Math.max(1, ...s.repos.map((r) => r.opened)) : 1;

  return (
    <Widget
      title={t("heading")}
      controls={
        <>
          <div
            className="dash-choice"
            role="group"
            aria-label={t("accessibility.timeRange")}
          >
            {(["7d", "30d", "90d"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setRange(option)}
                aria-pressed={range === option}
                className="nd-line nd-chip"
              >
                {option}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            aria-label={t("accessibility.refresh")}
            className="nd-line dash-tool"
            style={{ ["--line" as string]: MERGED }}
          >
            <RefreshCw
              className={loading ? "motion-safe:animate-spin" : ""}
              aria-hidden="true"
            />
          </button>
        </>
      }
    >
      {loading && !s ? (
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("accessibility.loading")}</span>
          <div aria-hidden="true" className="grid gap-12">
            <div className="dash-wait h-28" />
            <div className="dash-wait h-64" />
            <div className="dash-wait h-40" />
          </div>
        </div>
      ) : error && !s ? (
        <WidgetMessage
          error
          action={
            <button type="button" onClick={() => load()} className="nd-btn">
              {t("errors.tryAgain")}
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : s ? (
        <div
          className={`dash-parts ${loading ? "opacity-60" : ""}`}
          aria-busy={loading}
        >
          <div>
            <p className="mb-8 text-[17px]">
              {t("summaryDescription", { range: rangeLabel })}
            </p>
            <Facts
              facts={[
                {
                  label: t("stats.opened"),
                  value: numberFormat.format(s.opened),
                  color: OPENED,
                  note: s.sampled ? t("stats.latestSampled") : undefined,
                },
                {
                  label: t("stats.merged"),
                  value: numberFormat.format(s.merged),
                  color: MERGED,
                  note: s.closed
                    ? t("stats.closedUnmerged", {
                        count: numberFormat.format(s.closed),
                      })
                    : undefined,
                },
                {
                  label: t("stats.mergeRate"),
                  value:
                    s.mergeRate === null
                      ? "—"
                      : `${Math.round(s.mergeRate * 100)}%`,
                  color: "var(--c-gold)",
                  note: t("stats.mergeRateHint"),
                  tooltip: {
                    label: t("stats.mergeRateInfoLabel"),
                    body: t("stats.mergeRateTooltip"),
                  },
                },
                {
                  label: t("stats.timeToMerge"),
                  value: formatDuration(s.medianHoursToMerge, locale),
                  note: t("stats.median"),
                  tooltip: {
                    label: t("stats.timeToMergeInfoLabel"),
                    body: t("stats.timeToMergeTooltip"),
                  },
                },
                {
                  label: t("stats.firstReview"),
                  value: formatDuration(s.medianHoursToFirstReview, locale),
                  note: t("stats.medianByOthers"),
                  tooltip: {
                    label: t("stats.firstReviewInfoLabel"),
                    body: t("stats.firstReviewTooltip"),
                  },
                },
                {
                  label: t("stats.lines"),
                  value: `+${numberFormat.format(s.additions)}`,
                  color: "var(--c-green)",
                  note: t("stats.linesRemoved", {
                    count: numberFormat.format(s.deletions),
                  }),
                },
              ]}
            />
          </div>

          <Part
            title={t("chart.weeklyActivity")}
            aside={
              <div
                className="dash-choice"
                role="group"
                aria-label={t("accessibility.filterStatus")}
              >
                {(
                  [
                    { id: "all", label: t("filters.all") },
                    { id: "open", label: t("filters.open") },
                    { id: "merged", label: t("filters.merged") },
                  ] as const
                ).map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStatusFilter(id)}
                    aria-pressed={statusFilter === id}
                    className="nd-line nd-chip"
                    style={{ ["--line" as string]: MERGED }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {s.opened === 0 ? (
              <Empty>{t("chart.empty")}</Empty>
            ) : (
              <WeeklyChart weeks={s.weeks} filter={statusFilter} />
            )}
          </Part>

          <div className="dash-split">
            {(statusFilter === "all" || statusFilter === "open") && (
              <Part
                title={`${t("open.title", { count: numberFormat.format(s.openNow) })}${s.draftsNow ? ` (${t("open.draftCount", { count: numberFormat.format(s.draftsNow) })})` : ""}`}
                aside={
                  <label className="flex items-center gap-3">
                    {t("open.staleAfter")}
                    <span className="nd-line nd-chip dash-select">
                      <select
                        value={staleDays}
                        onChange={(e) => setStaleDays(Number(e.target.value))}
                      >
                        {[7, 14, 30].map((d) => (
                          <option key={d} value={d}>
                            {t("units.days", { count: numberFormat.format(d) })}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                }
              >
                {s.openList.length === 0 ? (
                  <Empty>{t("open.nothingOpen")}</Empty>
                ) : (
                  <ul className="pulls-list">
                    {s.openList.map((p) => {
                      const stale = p.ageDays >= staleDays;
                      return (
                        <li key={p.url}>
                          <a
                            href={safeExternalHref(p.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              ["--tone" as string]: stale ? STALE : OPENED,
                            }}
                          >
                            <b
                              title={
                                stale
                                  ? t("open.staleTitle", {
                                      days: numberFormat.format(staleDays),
                                    })
                                  : undefined
                              }
                            >
                              {t("units.daysShort", {
                                count: numberFormat.format(p.ageDays),
                              })}
                            </b>
                            <span>
                              <strong>{p.title}</strong>
                              {p.repo} #{p.number} ·{" "}
                              {p.isDraft
                                ? t("open.draft")
                                : p.reviewed
                                  ? t("open.reviewed")
                                  : t("open.awaitingReview")}
                            </span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Part>
            )}

            {(statusFilter === "all" || statusFilter === "merged") && (
              <Part title={t("merged.title")}>
                {s.recentMerged.length === 0 ? (
                  <Empty>{t("merged.empty")}</Empty>
                ) : (
                  <ul
                    className="pulls-list"
                    style={{ ["--tone" as string]: MERGED }}
                  >
                    {s.recentMerged.map((p) => (
                      <li key={p.url}>
                        <a
                          href={safeExternalHref(p.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <b title={t("merged.timeFromOpening")}>
                            {formatDuration(p.hoursToMerge, locale)}
                          </b>
                          <span>
                            <strong>{p.title}</strong>
                            {p.repo} #{p.number} · {timeAgo(p.mergedAt, locale)}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Part>
            )}
          </div>

          <div className="dash-split">
            <Part title={t("repos.title")}>
              {s.repos.length === 0 ? (
                <Empty>{t("repos.empty")}</Empty>
              ) : (
                <ul className="grid grid-cols-1 gap-5">
                  {s.repos.map((r) => (
                    <li key={r.repo}>
                      <p className="mb-2 flex flex-wrap justify-between gap-x-6">
                        <b className="min-w-0 break-words text-lg">{r.repo}</b>
                        <span>
                          {t("repos.mergedCount", {
                            merged: numberFormat.format(r.merged),
                            opened: numberFormat.format(r.opened),
                          })}
                        </span>
                      </p>
                      <div className="dash-shares !h-6 !bg-transparent">
                        <span
                          style={{
                            width: `${(r.merged / repoPeak) * 100}%`,
                            background: MERGED,
                          }}
                        />
                        <span
                          style={{
                            width: `${((r.opened - r.merged) / repoPeak) * 100}%`,
                            background: "#59618a",
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Part>

            <Part title={t("reviews.title", { range: rangeLabel })}>
              {s.reviews.total === 0 ? (
                <Empty>
                  {s.reviews.totalSampled
                    ? t("reviews.scopedSampleEmpty")
                    : t("reviews.empty")}
                </Empty>
              ) : (
                <div className="grid grid-cols-1 gap-6">
                  <ul className="nd-stats">
                    <li>
                      <b>
                        {numberFormat.format(s.reviews.total)}
                        {s.reviews.totalSampled ? "+" : ""}
                      </b>
                      <strong>{t("reviews.submitted")}</strong>
                    </li>
                    <li className="max-w-[26ch]">
                      <b>
                        {numberFormat.format(s.reviews.prsReviewed)}
                        {s.reviews.sampled ? "+" : ""}
                      </b>
                      <strong>{t("reviews.prsReviewed")}</strong>
                      <span className="block">
                        {t("reviews.prsReviewedTitle")}
                      </span>
                    </li>
                  </ul>
                  <p className="text-[17px]">
                    {reviewRatio === null ? (
                      t("reviews.comparePrompt")
                    ) : (
                      <>
                        {t.rich(
                          reviewRatio === 1
                            ? "reviews.ratioOne"
                            : "reviews.ratioMany",
                          {
                            ratio: numberFormat.format(reviewRatio),
                            num: (chunks) => <b>{chunks}</b>,
                          }
                        )}
                        {s.reviews.sampled
                          ? ` (${t("reviews.latestSampled")})`
                          : ""}
                        .
                      </>
                    )}
                  </p>
                  {reviewTotal > 0 && (
                    <div>
                      <div className="dash-shares">
                        {(
                          ["approved", "changesRequested", "commented"] as const
                        ).map((k) => (
                          <span
                            key={k}
                            style={{
                              width: `${(s.reviews[k] / reviewTotal) * 100}%`,
                              background: REVIEW_COLORS[k],
                            }}
                          />
                        ))}
                      </div>
                      <div className="pulls-key">
                        {(
                          [
                            ["approved", t("reviews.approved")],
                            ["changesRequested", t("reviews.changesRequested")],
                            ["commented", t("reviews.commented")],
                          ] as const
                        ).map(([k, label]) => (
                          <span key={k}>
                            <i style={{ background: REVIEW_COLORS[k] }} />
                            {label} {numberFormat.format(s.reviews[k])}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {s.reviews.topRepos.length > 0 && (
                    <ul
                      className="pulls-list"
                      style={{ ["--tone" as string]: OPENED }}
                    >
                      {s.reviews.topRepos.map((r) => (
                        <li key={r.repo}>
                          <a
                            href={safeExternalHref(
                              `https://github.com/${r.repo}`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <b>{numberFormat.format(r.count)}</b>
                            <span>{r.repo}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Part>
          </div>

          <Part
            title={t("insights.title")}
            aside={s.sampled && <span>{t("stats.latestSampled")}</span>}
          >
            <Facts
              facts={[
                {
                  label: t("insights.medianSize"),
                  value:
                    s.medianPRSize === null
                      ? "—"
                      : numberFormat.format(s.medianPRSize),
                  note: t("insights.changedLines"),
                },
                {
                  label: t("insights.largePRs"),
                  value: numberFormat.format(s.largePRCount),
                  color: STALE,
                  note:
                    s.largePRShare === null
                      ? "—"
                      : t("insights.largeShare", {
                          share: Math.round(s.largePRShare * 100),
                        }),
                },
                ...(s.smallPRMedianHours !== null &&
                s.largePRMedianHours !== null
                  ? [
                      {
                        label: t("insights.smallMergeTime"),
                        value: formatDuration(s.smallPRMedianHours, locale),
                        color: OPENED,
                        note: t("insights.smallThreshold"),
                      },
                      {
                        label: t("insights.largeMergeTime"),
                        value: formatDuration(s.largePRMedianHours, locale),
                        color: MERGED,
                        note: t("insights.largeThreshold"),
                      },
                    ]
                  : []),
              ]}
            />
            {(s.smallPRMedianHours === null ||
              s.largePRMedianHours === null) && (
              <p className="nd-note mt-6">{t("insights.comparisonHint")}</p>
            )}
          </Part>
        </div>
      ) : null}
    </Widget>
  );
}
