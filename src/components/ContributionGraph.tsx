"use client";

import {
  registerDashboardRefresh,
  fetchDashboardMetric,
} from "@/lib/dashboard-sync";
import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";
import CommitSearchPanel from "@/components/CommitSearchPanel";
import type { CommitItem } from "@/lib/github";
import WidgetSkeleton, { SkeletonBlock } from "./WidgetSkeleton";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

interface DayData {
  day: string;
  commits: number;
}

interface GraphPoint {
  date: string;
  you: number;
  friend: number;
}

interface ContributionSources {
  github?: Record<string, number>;
  gitlab?: Record<string, number>;
}

interface ContributionResponse {
  complete?: boolean;
  partialReason?: string;
  data: Record<string, number>;
  commits?: CommitItem[];
  sources?: ContributionSources;
}

type ViewMode = "bar" | "line" | "area";

const RANGES = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
];

const charts: { key: ViewMode; labelKey: string }[] = [
  { key: "bar", labelKey: "chartBar" },
  { key: "line", labelKey: "chartLine" },
  { key: "area", labelKey: "chartArea" },
];

function normalizeCommitCount(count: unknown): number {
  const numericCount = Number(count ?? 0);

  if (!Number.isFinite(numericCount) || numericCount <= 0) {
    return 0;
  }

  return numericCount;
}

function normalizeContributionData(data: Record<string, number>): DayData[] {
  return Object.entries(data)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, commits]) => ({
      day,
      commits: normalizeCommitCount(commits),
    }));
}

function getTotalCommits(data: DayData[]): number {
  return data.reduce(
    (total, day) => total + normalizeCommitCount(day.commits),
    0
  );
}

function mergeContributionData(
  myData: DayData[],
  friendData: DayData[]
): GraphPoint[] {
  const map = new Map<string, GraphPoint>();

  myData.forEach((d) => {
    map.set(d.day, {
      date: d.day,
      you: normalizeCommitCount(d.commits),
      friend: 0,
    });
  });

  friendData.forEach((d) => {
    if (!map.has(d.day)) {
      map.set(d.day, {
        date: d.day,
        you: 0,
        friend: normalizeCommitCount(d.commits),
      });
    } else {
      map.get(d.day)!.friend = normalizeCommitCount(d.commits);
    }
  });

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function mergeContributionSources(
  sources: ContributionSources | undefined,
  fallback: Record<string, number>
): Record<string, number> {
  if (!sources) return fallback;

  const github = sources.github ?? fallback;
  const gitlab = sources.gitlab ?? {};
  const merged = { ...github };

  for (const [day, commits] of Object.entries(gitlab)) {
    merged[day] =
      normalizeCommitCount(merged[day]) + normalizeCommitCount(commits);
  }

  return merged;
}

function getLocalDateString(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default function ContributionGraph() {
  const today = getLocalDateString();
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [partialReason, setPartialReason] = useState<string | null>(null);
  const [data, setData] = useState<DayData[]>([]);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState<number>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("devtrack:contribution-range");
        if (
          stored === "7" ||
          stored === "30" ||
          stored === "90" ||
          stored === "365"
        ) {
          return Number(stored);
        }
      } catch {}
    }
    return 30;
  });
  const [chartType, setChartType] = useState<ViewMode>("bar");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const updatedLabel = useMinutesAgo(lastUpdated);
  const [error, setError] = useState<string | null>(null);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [usesTouchTooltip, setUsesTouchTooltip] = useState(false);
  const [repo, setRepo] = useState<string>("all");
  const [repoOptions, setRepoOptions] = useState<string[]>([]);

  // Compare mode state
  const [compareMode, setCompareMode] = useState(false);
  const [compareUser, setCompareUser] = useState<string | null>(null);
  const [friendData, setFriendData] = useState<DayData[]>([]);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareRequestId, setCompareRequestId] = useState(0);

  // Custom range state
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [showPopover, setShowPopover] = useState(false);
  const popoverBoxRef = useKeepInViewport<HTMLDivElement>(showPopover);
  const [customLabel, setCustomLabel] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Fetch my data
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("devtrack:contribution-range");
        if (
          stored === "7" ||
          stored === "30" ||
          stored === "90" ||
          stored === "365"
        ) {
          setDays(Number(stored));
        } else {
          localStorage.setItem("devtrack:contribution-range", "30");
          setDays(30);
        }
      } catch (e) {
        setDays(30);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;

    const media = window.matchMedia("(hover: none), (pointer: coarse)");
    const updateTooltipMode = () => setUsesTouchTooltip(media.matches);

    updateTooltipMode();
    media.addEventListener("change", updateTooltipMode);

    return () => media.removeEventListener("change", updateTooltipMode);
  }, []);

  const handleRangeChange = (newDays: number) => {
    setDays(newDays);
    setCustomLabel(null);
    setCustomFrom("");
    setCustomTo("");
    setAppliedFrom("");
    setAppliedTo("");
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("devtrack:contribution-range", String(newDays));
      } catch (e) {}
    }
  };

  useEffect(() => {
    let active = true;

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    const accountParam =
      selectedAccount !== null
        ? `&accountId=${encodeURIComponent(selectedAccount)}`
        : "";
    const repoParam = repo !== "all" ? `&repo=${repo}` : "";
    const timezoneParam = `&timezone=${encodeURIComponent(timezone)}`;
    const url =
      customLabel && appliedFrom && appliedTo
        ? `/api/metrics/contributions?from=${appliedFrom}&to=${appliedTo}${accountParam}${repoParam}${timezoneParam}`
        : `/api/metrics/contributions?days=${days}${accountParam}${repoParam}${timezoneParam}`;

    let latest = 0;
    async function processFetch(sync = false) {
      const request = ++latest;
      if (active) {
        setLoading(true);
        setError(null);
        setData([]);
        setCommits([]);
        setPartialReason(null);
      }
      // 2. Perform background sync / standard fetch
      try {
        const r = await fetchDashboardMetric(url, sync);
        if (!r.ok) throw new Error("API error");
        const res: ContributionResponse = await r.json();

        if (!active || request !== latest) return;

        const merged = mergeContributionSources(res.sources, res.data ?? {});
        const sorted = normalizeContributionData(merged);

        setData(sorted);
        setPartialReason(
          res.complete === false
            ? (res.partialReason ?? t("commitsChart.partialReasonDefault"))
            : null
        );
        setCommits(res.commits ?? []);
        setError(null);
        setLastUpdated(new Date());
      } catch (err) {
        if (active && request === latest) setError(t("commitsChart.loadError"));
        if (sync) throw err;
      } finally {
        if (active && request === latest) {
          setLoading(false);
        }
      }
    }

    void processFetch();
    const unregister = registerDashboardRefresh(() => processFetch(true));

    return () => {
      unregister();
      active = false;
    };
  }, [days, selectedAccount, appliedFrom, appliedTo, customLabel, repo, t]);

  // Repo filter options: the repos of the account the graph is showing.
  useEffect(() => {
    let active = true;
    const accountParam =
      selectedAccount !== null
        ? `&accountId=${encodeURIComponent(selectedAccount)}`
        : "";
    let latest = 0;
    async function refreshRepos(sync = false) {
      const request = ++latest;
      try {
        const response = await fetchDashboardMetric(
          `/api/metrics/repos?days=90${accountParam}`,
          sync
        );
        if (!response.ok) throw new Error("Failed to fetch repos");
        const data: { repos: { name: string }[] } = await response.json();
        if (!active || request !== latest) return;
        const names = data.repos.map((r) => r.name);
        setRepoOptions(names);
        setRepo((current) =>
          current === "all" || names.includes(current) ? current : "all"
        );
      } catch (error) {
        if (sync) throw error;
      }
    }
    void refreshRepos();
    const unregister = registerDashboardRefresh(() => refreshRepos(true));
    return () => {
      unregister();
      active = false;
    };
  }, [selectedAccount]);

  useEffect(() => {
    let active = true;

    if (!compareMode || !compareUser) {
      setFriendData([]);
      setCompareError(null);
      setCompareLoading(false);
      return () => {
        active = false;
      };
    }

    const username = compareUser;
    let latest = 0;
    async function refreshComparison(sync = false) {
      const request = ++latest;
      setCompareLoading(true);
      setCompareError(null);
      setFriendData([]);
      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const url = `/api/metrics/contributions?days=${days}&username=${encodeURIComponent(username)}&timezone=${encodeURIComponent(timezone)}`;
        const response = await fetchDashboardMetric(url, sync);
        if (!response.ok) throw new Error("Failed to fetch friend data");
        const res: { data: Record<string, number> } = await response.json();
        if (active && request === latest)
          setFriendData(normalizeContributionData(res.data ?? {}));
      } catch (error) {
        if (active && request === latest)
          setCompareError(t("commitsChart.friendLoadError"));
        if (sync) throw error;
      } finally {
        if (active && request === latest) setCompareLoading(false);
      }
    }
    void refreshComparison();
    const unregister = registerDashboardRefresh(() => refreshComparison(true));
    return () => {
      unregister();
      active = false;
    };
  }, [compareMode, compareUser, days, compareRequestId, t]);

  useEffect(() => {
    const onCompareUser = (event: Event) => {
      const customEvent = event as CustomEvent<{ username?: string }>;
      const username = customEvent.detail?.username?.trim();
      if (!username) return;
      setCompareUser(username);
      setCompareMode(true);
      setCompareError(null);
      setCompareRequestId((prev) => prev + 1);
    };

    const onClearCompareUser = () => {
      setCompareMode(false);
      setCompareUser(null);
      setFriendData([]);
      setCompareError(null);
    };

    window.addEventListener(
      "devtrack:compare-user",
      onCompareUser as EventListener
    );
    window.addEventListener("devtrack:clear-compare-user", onClearCompareUser);

    return () => {
      window.removeEventListener(
        "devtrack:compare-user",
        onCompareUser as EventListener
      );
      window.removeEventListener(
        "devtrack:clear-compare-user",
        onClearCompareUser
      );
    };
  }, []);

  useEffect(() => {
    const handleToggleChart = () => {
      setChartType((prev) => {
        if (prev === "bar") return "line";
        if (prev === "line") return "area";
        return "bar";
      });
    };
    window.addEventListener("toggleChart", handleToggleChart);
    return () => window.removeEventListener("toggleChart", handleToggleChart);
  }, []);

  useEffect(() => {
    if (!showPopover) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowPopover(false);
    };
    const handleClick = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setShowPopover(false);
      }
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleClick);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClick);
    };
  }, [showPopover]);

  const handleClearCompare = () => {
    window.dispatchEvent(new Event("devtrack:clear-compare-user"));
    setCompareMode(false);
    setCompareUser(null);
    setFriendData([]);
    setCompareError(null);
  };

  const handleCustomApply = () => {
    setCustomError(null);
    const today = getLocalDateString();

    if (!customFrom || !customTo) {
      setCustomError(t("commitsChart.selectBothDates"));
      return;
    }
    if (customFrom > customTo) {
      setCustomError(t("commitsChart.startBeforeEnd"));
      return;
    }
    if (customTo > today) {
      setCustomError(t("commitsChart.endNotFuture"));
      return;
    }
    const msPerDay = 1000 * 60 * 60 * 24;
    const diff =
      (new Date(customTo).getTime() - new Date(customFrom).getTime()) /
      msPerDay;
    if (diff > 365 * 2) {
      setCustomError(t("commitsChart.maxRange"));
      return;
    }

    const fmt = (d: string) => {
      const [year, month, day] = d.split("-").map(Number);
      return new Date(year, month - 1, day).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
      });
    };
    setAppliedFrom(customFrom);
    setAppliedTo(customTo);
    setCustomLabel(`${fmt(customFrom)} – ${fmt(customTo)}`);
    setShowPopover(false);
  };

  const mergedData =
    compareMode && data.length > 0
      ? mergeContributionData(data, friendData)
      : [];

  const displayData = compareMode ? mergedData : data;
  const hasFriendData = compareMode && friendData.length > 0 && !compareError;
  const tooltipTrigger = usesTouchTooltip ? "click" : "hover";
  const totalCommits = compareMode
    ? getTotalCommits(data)
    : getTotalCommits(displayData as DayData[]);

  if (loading) {
    return (
      <WidgetSkeleton
        title={t("commitsChart.title")}
        className="transition-[opacity,transform] duration-300 fade-in-up"
      >
        <div className="flex justify-between items-center mb-4">
          <SkeletonBlock className="h-6 w-32" />
          <SkeletonBlock className="h-8 w-64" />
        </div>
        <SkeletonBlock className="h-[220px] w-full" />
      </WidgetSkeleton>
    );
  }

  return (
    <div
      id="contribution-activity"
      className="px-frame bg-[var(--card)] p-6 fade-in-up"
    >
      <div className="flex flex-wrap items-center justify-between mb-4 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm md:text-base lg:text-lg font-semibold text-[var(--foreground)]">
            {compareMode && compareUser
              ? t("commitsChart.compareTitle", { user: compareUser })
              : t("commitsChart.title")}
          </h2>
          {compareMode && compareError && (
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {compareError}
            </p>
          )}
          {compareMode && compareLoading && (
            <p className="text-xs text-[var(--muted-foreground)] mt-1">
              {t("commitsChart.loadingFriend")}
            </p>
          )}
          {!compareMode && !loading && !error && (
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {t("commitsChart.totalCommits", { count: totalCommits })}
              {partialReason && (
                <span className="block mt-1" role="status">
                  {t("commitsChart.partialHistory", { reason: partialReason })}
                </span>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Repo Filter */}
          <select
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            aria-label="Filter by repository"
            className="bg-slate-700 text-slate-300 text-sm rounded-lg px-2 py-1 border border-slate-600"
          >
            <option value="all">{t("commitsChart.allRepos")}</option>
            {repoOptions.map((r) => (
              <option key={r} value={r}>
                {r.split("/")[1]}
              </option>
            ))}
          </select>

          {/* Range buttons */}
          <div className="flex gap-1 rounded-lg border border-[var(--border)] bg-[var(--background)] p-1">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => handleRangeChange(r.days)}
                aria-label={t("commitsChart.rangeAria", { days: r.days })}
                aria-pressed={days === r.days && !customLabel}
                className={`px-3 py-1 rounded-md text-sm font-medium transition-colors ${
                  days === r.days && !customLabel
                    ? "bg-[var(--accent)] text-[var(--background)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Custom date range */}
          <div className="relative" ref={popoverRef}>
            <button
              onClick={() => setShowPopover((v) => !v)}
              aria-label={
                customLabel
                  ? t("commitsChart.customAriaWithLabel", {
                      label: customLabel,
                    })
                  : t("commitsChart.customAria")
              }
              aria-expanded={showPopover}
              className={`px-3 py-1 rounded-md text-sm font-medium transition-colors border border-[var(--border)] ${
                customLabel
                  ? "bg-[var(--accent)] text-[var(--background)]"
                  : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              {customLabel ?? t("commitsChart.customButton")}
            </button>

            {showPopover && (
              <div
                ref={popoverBoxRef}
                className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-lg"
              >
                <p className="text-sm font-medium text-[var(--foreground)] mb-3">
                  {t("commitsChart.customTitle")}
                </p>
                <div className="flex flex-col gap-2">
                  <label className="text-xs text-[var(--muted-foreground)]">
                    {t("commitsChart.startDate")}
                    <input
                      type="date"
                      value={customFrom}
                      max={today}
                      onChange={(e) => {
                        setCustomFrom(e.target.value);
                        if (!customTo) {
                          setCustomTo(today);
                        }
                      }}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
                    />
                  </label>
                  <label className="text-xs text-[var(--muted-foreground)]">
                    {t("commitsChart.endDate")}
                    <input
                      type="date"
                      value={customTo}
                      max={today}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
                    />
                  </label>
                  {customError && (
                    <p className="text-xs text-[var(--destructive)]">
                      {customError}
                    </p>
                  )}
                  {customLabel && (
                    <button
                      onClick={() => {
                        setCustomLabel(null);
                        setCustomFrom("");
                        setCustomTo("");
                        setAppliedFrom("");
                        setAppliedTo("");
                        setCustomError(null);
                        setShowPopover(false);
                      }}
                      className="w-full rounded-md border border-[var(--border)] py-1.5 text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    >
                      {t("commitsChart.clear")}
                    </button>
                  )}
                  <button
                    onClick={handleCustomApply}
                    className="mt-1 w-full rounded-md bg-[var(--accent)] py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90 transition-opacity active:scale-95"
                  >
                    {t("commitsChart.apply")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Chart Toggle Buttons */}
          {displayData.length > 0 && !error && (
            <div
              role="group"
              aria-label={t("commitsChart.chartTypeAria")}
              className="flex gap-1 rounded-lg border border-[var(--border)] bg-[var(--background)] p-1 text-sm"
            >
              {charts.map((chart) => (
                <button
                  key={chart.key}
                  type="button"
                  onClick={() => setChartType(chart.key)}
                  aria-pressed={chartType === chart.key}
                  className={`relative px-3 py-1 rounded-md transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    chartType === chart.key
                      ? "bg-[var(--accent)] text-[var(--background)] font-semibold"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {t(`commitsChart.${chart.labelKey}`)}
                  {chartType === chart.key && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-[3px] h-0.5 w-4 rounded-full bg-[var(--background)]"
                    />
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Clear compare button */}
          {compareMode && (
            <button
              onClick={handleClearCompare}
              aria-label={t("commitsChart.clearCompareAria")}
              className="px-3 py-1 rounded-md text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors border border-[var(--border)]"
            >
              {t("commitsChart.clear")}
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="flex h-[220px] items-center rounded-lg border border-[var(--border)] bg-[var(--background)] px-4">
          <p className="text-sm text-[var(--muted-foreground)]">
            {error} {t("commitsChart.tryRefreshing")}
          </p>
        </div>
      ) : displayData.length === 0 ? (
        <p className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--background)] px-4 text-sm text-[var(--muted-foreground)]">
          {t("commitsChart.emptyState", { days })}
        </p>
      ) : (
        <div className="h-[220px] w-full overflow-hidden">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "bar" ? (
              <BarChart data={displayData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey={compareMode ? "date" : "day"} hide />
                <YAxis stroke="var(--muted-foreground)" allowDecimals={false} />
                <Tooltip
                  trigger={tooltipTrigger}
                  contentStyle={{
                    background: "var(--card)",
                    color: "var(--foreground)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                  }}
                  labelStyle={{
                    color: "var(--foreground)",
                    fontSize: "12px",
                  }}
                  cursor={false}
                />
                {hasFriendData && (
                  <Legend
                    wrapperStyle={{
                      color: "var(--muted-foreground)",
                      fontSize: "12px",
                    }}
                    className="hidden sm:block"
                  />
                )}

                {compareMode && hasFriendData ? (
                  <>
                    <Bar
                      dataKey="you"
                      fill="var(--accent)"
                      radius={[4, 4, 0, 0]}
                      name={t("commitsChart.youSeries")}
                    />
                    <Bar
                      dataKey="friend"
                      fill="var(--muted-foreground)"
                      radius={[4, 4, 0, 0]}
                      name={`${compareUser}`}
                    />
                  </>
                ) : (
                  <Bar
                    dataKey="commits"
                    fill="var(--accent)"
                    radius={[4, 4, 0, 0]}
                  />
                )}
              </BarChart>
            ) : chartType === "line" ? (
              <LineChart data={displayData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey={compareMode ? "date" : "day"} hide />
                <YAxis stroke="var(--muted-foreground)" allowDecimals={false} />
                <Tooltip
                  trigger={tooltipTrigger}
                  contentStyle={{
                    background: "var(--card)",
                    color: "var(--foreground)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                  }}
                  labelStyle={{
                    color: "var(--foreground)",
                    fontSize: "12px",
                  }}
                  cursor={false}
                />

                {hasFriendData && (
                  <Legend
                    wrapperStyle={{
                      color: "var(--muted-foreground)",
                      fontSize: "12px",
                    }}
                    className="hidden sm:block"
                  />
                )}

                {compareMode && hasFriendData ? (
                  <>
                    <Line
                      type="monotone"
                      dataKey="you"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      dot={false}
                      name={t("commitsChart.youSeries")}
                    />
                    <Line
                      type="monotone"
                      dataKey="friend"
                      stroke="var(--muted-foreground)"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={false}
                      name={`${compareUser}`}
                    />
                  </>
                ) : (
                  <Line
                    type="monotone"
                    dataKey="commits"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    dot={false}
                  />
                )}
              </LineChart>
            ) : (
              <AreaChart data={displayData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey={compareMode ? "date" : "day"} hide />
                <YAxis stroke="var(--muted-foreground)" allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: "var(--card)",
                    color: "var(--foreground)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                  }}
                  labelStyle={{
                    color: "var(--foreground)",
                    fontSize: "12px",
                  }}
                  cursor={false}
                />

                {hasFriendData && (
                  <Legend
                    wrapperStyle={{
                      color: "var(--muted-foreground)",
                      fontSize: "12px",
                    }}
                    className="hidden sm:block"
                  />
                )}

                {compareMode && hasFriendData ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="you"
                      stroke="var(--accent)"
                      fill="var(--accent)"
                      fillOpacity={0.3}
                      name={t("commitsChart.youSeries")}
                    />
                    <Area
                      type="monotone"
                      dataKey="friend"
                      stroke="var(--muted-foreground)"
                      fill="var(--muted-foreground)"
                      fillOpacity={0.3}
                      name={`${compareUser}`}
                    />
                  </>
                ) : (
                  <Area
                    type="monotone"
                    dataKey="commits"
                    stroke="var(--accent)"
                    fill="var(--accent)"
                    fillOpacity={0.3}
                  />
                )}
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {updatedLabel && !compareMode && (
        <p className="mt-2 text-right text-xs text-[var(--muted-foreground)]">
          {updatedLabel}
        </p>
      )}

      {compareMode && compareUser && !compareLoading && !compareError && (
        <p className="mt-2 text-right text-xs text-[var(--muted-foreground)]">
          {t("commitsChart.comparingWith", { user: compareUser })}
        </p>
      )}

      {!compareMode && (
        <CommitSearchPanel commits={commits} loading={loading} />
      )}
    </div>
  );
}
