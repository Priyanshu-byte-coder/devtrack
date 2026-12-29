"use client";

export type MetricStatusFilter = "all" | "open" | "merged";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ExternalLink,
  GitMerge,
  GitPullRequest,
  RefreshCw,
} from "lucide-react";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useAccount } from "@/components/AccountContext";
import { SkeletonBlock } from "./WidgetSkeleton";
import { safeExternalHref } from "@/lib/safe-url";
import {
  arcadeTabClass,
  arcadeToggleBarClass,
  hudLabelClass,
} from "@/components/ui/arcade";
import { nativeSelectClass } from "@/components/ui/select";
import type { PullRequestRange, PullRequestSummary } from "@/lib/pull-requests";

const OPENED = "#6ba8ff";
const MERGED = "#34d399";
const CLOSED = "#94a3b8";
const STALE = "#fb923c";
const REVIEW_COLORS = {
  approved: "#34d399",
  changesRequested: "#fb923c",
  commented: "#c77dff",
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

function Panel({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 bg-[var(--control)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className={hudLabelClass}>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function StatTile({
  label,
  value,
  hint,
  color,
}: {
  label: string;
  value: string;
  hint?: string;
  color: string;
}) {
  return (
    <div
      className="stat-cell min-w-0 p-3 sm:p-4"
      style={{ "--stat-c": color } as CSSProperties}
      title={hint}
    >
      <div className={hudLabelClass}>{label}</div>
      <div className="stat-value mt-2 truncate text-lg sm:text-xl">{value}</div>
      {hint && (
        <div className="mt-1 break-words text-[11px] leading-tight text-[var(--muted-foreground)]">
          {hint}
        </div>
      )}
    </div>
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
        className="flex h-32 items-end gap-1.5 border-b-2 border-[var(--border)] sm:gap-3"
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
            className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 sm:gap-1"
            title={t("chart.weekTitle", {
              date: weekLabel(w.weekStart, locale),
              summary: describeCounts(w),
            })}
          >
            {series.map(({ key, color }) => {
              const count = w[key];
              return (
                <div
                  key={key}
                  className="w-full max-w-4 transition-[height] duration-500"
                  style={{
                    height: `${Math.max(Number(count) > 0 ? 6 : 2, (Number(count) / peak) * 100)}%`,
                    background:
                      Number(count) > 0
                        ? String(color)
                        : "color-mix(in srgb, var(--border) 70%, transparent)",
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 sm:gap-3">
        {weeks.map((w, i) => (
          <div
            key={w.weekStart}
            className="min-w-0 flex-1 truncate text-center text-[10px] text-[var(--muted-foreground)]"
          >
            {/* Every label on short ranges; every other one on 90 days. */}
            {weeks.length <= 6 || i % 2 === 0
              ? weekLabel(w.weekStart, locale)
              : ""}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-[var(--muted-foreground)]">
        {series.map(({ label, color }) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5" style={{ background: color }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-6 text-center text-sm text-[var(--muted-foreground)]">
      {children}
    </p>
  );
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
  const repoPeak = s ? Math.max(1, ...s.repos.map((r) => r.opened)) : 1;

  return (
    <div className="px-frame space-y-5 bg-[var(--card)] p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("heading")}
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {t("summaryDescription", { range: rangeLabel })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <div
            className={arcadeToggleBarClass}
            role="group"
            aria-label={t("accessibility.timeRange")}
          >
            {(["7d", "30d", "90d"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setRange(option)}
                aria-pressed={range === option}
                className={arcadeTabClass(range === option)}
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
            className="border border-[var(--border)] bg-[var(--background)] p-2.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {loading && !s ? (
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">{t("accessibility.loading")}</span>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <SkeletonBlock key={i} className="h-[104px]" />
            ))}
          </div>
          <SkeletonBlock className="h-[236px]" />
          <div className="grid gap-4 lg:grid-cols-2">
            <SkeletonBlock className="h-[127px]" />
            <SkeletonBlock className="h-[127px]" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <SkeletonBlock className="h-[127px]" />
            <SkeletonBlock className="h-[127px]" />
          </div>
        </div>
      ) : error && !s ? (
        <div className="border-2 border-red-500/40 p-4 text-sm">
          <p className="text-[var(--card-foreground)]">{error}</p>
          <button type="button" onClick={() => load()} className="px-btn mt-3">
            {t("errors.tryAgain")}
          </button>
        </div>
      ) : s ? (
        <div
          className={`space-y-4 ${loading ? "opacity-60" : ""}`}
          aria-busy={loading}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile
              label={t("stats.opened")}
              value={numberFormat.format(s.opened)}
              color={OPENED}
              hint={s.sampled ? t("stats.latestSampled") : undefined}
            />
            <StatTile
              label={t("stats.merged")}
              value={numberFormat.format(s.merged)}
              color={MERGED}
              hint={
                s.closed
                  ? t("stats.closedUnmerged", {
                      count: numberFormat.format(s.closed),
                    })
                  : undefined
              }
            />
            <StatTile
              label={t("stats.mergeRate")}
              value={
                s.mergeRate === null ? "—" : `${Math.round(s.mergeRate * 100)}%`
              }
              color="#c77dff"
              hint={t("stats.mergeRateHint")}
            />
            <StatTile
              label={t("stats.timeToMerge")}
              value={formatDuration(s.medianHoursToMerge, locale)}
              color="#22d3ee"
              hint={t("stats.median")}
            />
            <StatTile
              label={t("stats.firstReview")}
              value={formatDuration(s.medianHoursToFirstReview, locale)}
              color="#f2c14e"
              hint={
                s.p90HoursToFirstReview === null
                  ? t("stats.medianByOthers")
                  : t("stats.medianByOthersP90", {
                      p90: formatDuration(s.p90HoursToFirstReview, locale),
                    })
              }
            />
            <StatTile
              label={t("stats.approvalToMerge")}
              value={formatDuration(s.medianHoursApprovalToMerge, locale)}
              color={MERGED}
              hint={
                s.p90HoursApprovalToMerge === null
                  ? t("stats.median")
                  : t("stats.medianP90NoDrafts", {
                      p90: formatDuration(s.p90HoursApprovalToMerge, locale),
                    })
              }
            />
            <StatTile
              label={t("stats.reviewCycles")}
              value={
                s.medianReviewCycles === null
                  ? "—"
                  : numberFormat.format(s.medianReviewCycles)
              }
              color={OPENED}
              hint={
                s.p90ReviewCycles === null
                  ? t("stats.median")
                  : t("stats.medianP90", {
                      p90: numberFormat.format(s.p90ReviewCycles),
                    })
              }
            />
            <StatTile
              label={t("stats.lines")}
              value={`+${numberFormat.format(s.additions)}`}
              color={STALE}
              hint={t("stats.linesRemoved", {
                count: numberFormat.format(s.deletions),
              })}
            />
          </div>

          <Panel
            title={t("insights.title")}
            aside={
              s.sampled ? (
                <span className="text-xs text-[var(--muted-foreground)]">
                  {t("stats.latestSampled")}
                </span>
              ) : undefined
            }
          >
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile
                label={t("insights.medianSize")}
                value={
                  s.medianPRSize === null
                    ? "—"
                    : numberFormat.format(s.medianPRSize)
                }
                color="#22d3ee"
                hint={t("insights.changedLines")}
              />
              <StatTile
                label={t("insights.largePRs")}
                value={numberFormat.format(s.largePRCount)}
                color={STALE}
                hint={
                  s.largePRShare === null
                    ? "—"
                    : t("insights.largeShare", {
                        share: Math.round(s.largePRShare * 100),
                      })
                }
              />
              {s.smallPRMedianHours !== null &&
              s.largePRMedianHours !== null ? (
                <>
                  <StatTile
                    label={t("insights.smallMergeTime")}
                    value={formatDuration(s.smallPRMedianHours, locale)}
                    color={OPENED}
                    hint={t("insights.smallThreshold")}
                  />
                  <StatTile
                    label={t("insights.largeMergeTime")}
                    value={formatDuration(s.largePRMedianHours, locale)}
                    color={MERGED}
                    hint={t("insights.largeThreshold")}
                  />
                </>
              ) : (
                <div className="col-span-2 flex items-center text-xs leading-relaxed text-[var(--muted-foreground)] lg:col-span-2">
                  {t("insights.comparisonHint")}
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title={t("chart.weeklyActivity")}
            aside={
              <div
                className={arcadeToggleBarClass}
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
                    className={arcadeTabClass(statusFilter === id)}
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
          </Panel>

          <div
            className={
              statusFilter === "all"
                ? "grid gap-4 lg:grid-cols-2"
                : "grid gap-4 grid-cols-1"
            }
          >
            {(statusFilter === "all" || statusFilter === "open") && (
              <Panel
                title={`${t("open.title", { count: numberFormat.format(s.openNow) })}${s.draftsNow ? ` (${t("open.draftCount", { count: numberFormat.format(s.draftsNow) })})` : ""}`}
                aside={
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
                    {t("open.staleAfter")}
                    <select
                      value={staleDays}
                      onChange={(e) => setStaleDays(Number(e.target.value))}
                      className={`${nativeSelectClass} px-1.5 py-0.5 text-[11px]`}
                    >
                      {[7, 14, 30].map((d) => (
                        <option key={d} value={d}>
                          {t("units.days", { count: numberFormat.format(d) })}
                        </option>
                      ))}
                    </select>
                  </label>
                }
              >
                {s.openList.length === 0 ? (
                  <Empty>{t("open.nothingOpen")}</Empty>
                ) : (
                  <ul className="space-y-1.5">
                    {s.openList.map((p) => {
                      const stale = p.ageDays >= staleDays;
                      return (
                        <li key={p.url}>
                          <a
                            href={safeExternalHref(p.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex items-center gap-3 bg-[var(--card)] px-3 py-2 hover:outline hover:outline-2 hover:outline-[var(--border)]"
                          >
                            <GitPullRequest
                              className="h-4 w-4 shrink-0"
                              style={{ color: p.isDraft ? CLOSED : OPENED }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-[var(--card-foreground)] group-hover:text-[var(--accent)]">
                                {p.title}
                              </span>
                              <span className="block truncate text-[11px] text-[var(--muted-foreground)]">
                                {p.repo} #{p.number}
                                {p.isDraft
                                  ? ` · ${t("open.draft")}`
                                  : p.reviewed
                                    ? ` · ${t("open.reviewed")}`
                                    : ` · ${t("open.awaitingReview")}`}
                              </span>
                            </span>
                            <span
                              className="shrink-0 font-pixel text-[10px] uppercase"
                              style={{
                                color: stale
                                  ? STALE
                                  : "var(--muted-foreground)",
                              }}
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
                              {stale ? " ⚠" : ""}
                            </span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            )}

            {(statusFilter === "all" || statusFilter === "merged") && (
              <Panel title={t("merged.title")}>
                {s.recentMerged.length === 0 ? (
                  <Empty>{t("merged.empty")}</Empty>
                ) : (
                  <ul className="space-y-1.5">
                    {s.recentMerged.map((p) => (
                      <li key={p.url}>
                        <a
                          href={safeExternalHref(p.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-center gap-3 bg-[var(--card)] px-3 py-2 hover:outline hover:outline-2 hover:outline-[var(--border)]"
                        >
                          <GitMerge
                            className="h-4 w-4 shrink-0"
                            style={{ color: MERGED }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-[var(--card-foreground)] group-hover:text-[var(--accent)]">
                              {p.title}
                            </span>
                            <span className="block truncate text-[11px] text-[var(--muted-foreground)]">
                              {p.repo} #{p.number} ·{" "}
                              {timeAgo(p.mergedAt, locale)}
                            </span>
                          </span>
                          <span
                            className="shrink-0 font-pixel text-[10px] uppercase text-[var(--muted-foreground)]"
                            title={t("merged.timeFromOpening")}
                          >
                            {formatDuration(p.hoursToMerge, locale)}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={t("repos.title")}>
              {s.repos.length === 0 ? (
                <Empty>{t("repos.empty")}</Empty>
              ) : (
                <ul className="space-y-3">
                  {s.repos.map((r) => (
                    <li key={r.repo}>
                      <div className="flex items-baseline justify-between gap-3 text-xs">
                        <span className="truncate text-[var(--card-foreground)]">
                          {r.repo}
                        </span>
                        <span className="shrink-0 text-[var(--muted-foreground)]">
                          {t("repos.mergedCount", {
                            merged: numberFormat.format(r.merged),
                            opened: numberFormat.format(r.opened),
                          })}
                        </span>
                      </div>
                      <div className="mt-1 h-2.5 bg-[var(--card)]">
                        <div
                          className="relative h-full"
                          style={{
                            width: `${(r.opened / repoPeak) * 100}%`,
                            background: OPENED,
                          }}
                        >
                          <div
                            className="absolute inset-y-0 left-0"
                            style={{
                              width: `${(r.merged / r.opened) * 100}%`,
                              background: MERGED,
                            }}
                          />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={t("reviews.title", { range: rangeLabel })}>
              {s.reviews.total === 0 ? (
                <Empty>
                  {s.reviews.totalSampled
                    ? t("reviews.scopedSampleEmpty")
                    : t("reviews.empty")}
                </Empty>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <div className="stat-value text-3xl">
                        {numberFormat.format(s.reviews.total)}
                        {s.reviews.totalSampled ? "+" : ""}
                      </div>
                      <div className="text-xs text-[var(--muted-foreground)]">
                        {t("reviews.submitted")}
                      </div>
                    </div>
                    <div
                      className="text-right"
                      title={t("reviews.prsReviewedTitle")}
                    >
                      <div className="stat-value text-3xl">
                        {numberFormat.format(s.reviews.prsReviewed)}
                        {s.reviews.sampled ? "+" : ""}
                      </div>
                      <div className="text-xs text-[var(--muted-foreground)]">
                        {t("reviews.prsReviewed")}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)]">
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
                            num: (chunks) => (
                              <span className="font-pixel text-[var(--card-foreground)]">
                                {chunks}
                              </span>
                            ),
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
                      <div className="flex h-3 overflow-hidden bg-[var(--card)]">
                        {(
                          ["approved", "changesRequested", "commented"] as const
                        ).map((k) =>
                          s.reviews[k] > 0 ? (
                            <div
                              key={k}
                              style={{
                                width: `${(s.reviews[k] / reviewTotal) * 100}%`,
                                background: REVIEW_COLORS[k],
                              }}
                            />
                          ) : null
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted-foreground)]">
                        {(
                          [
                            ["approved", t("reviews.approved")],
                            ["changesRequested", t("reviews.changesRequested")],
                            ["commented", t("reviews.commented")],
                          ] as const
                        ).map(([k, label]) => (
                          <span
                            key={k}
                            className="inline-flex items-center gap-1.5"
                          >
                            <span
                              className="h-2.5 w-2.5"
                              style={{ background: REVIEW_COLORS[k] }}
                            />
                            {label} {numberFormat.format(s.reviews[k])}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {s.reviews.topRepos.length > 0 && (
                    <ul className="space-y-1 text-xs">
                      {s.reviews.topRepos.map((r) => (
                        <li key={r.repo} className="flex justify-between gap-3">
                          <a
                            href={safeExternalHref(
                              `https://github.com/${r.repo}`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-w-0 items-center gap-1 truncate text-[var(--card-foreground)] hover:text-[var(--accent)]"
                          >
                            <span className="truncate">{r.repo}</span>
                            <ExternalLink
                              className="h-3 w-3 shrink-0 opacity-60"
                              aria-hidden="true"
                            />
                          </a>
                          <span className="shrink-0 text-[var(--muted-foreground)]">
                            {numberFormat.format(r.count)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Panel>
          </div>
        </div>
      ) : null}
    </div>
  );
}
