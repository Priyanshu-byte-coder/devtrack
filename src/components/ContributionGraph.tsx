"use client";

import { registerDashboardRefresh } from "@/lib/dashboard-sync";
import {
  contributionRangeDays,
  MAX_CUSTOM_RANGE_DAYS,
} from "@/lib/contribution-range";
import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";
import CommitSearchPanel from "@/components/CommitSearchPanel";
import type { CommitItem } from "@/lib/github";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import {
  BlockBar,
  CHART_AXIS,
  CHART_GRID,
  CHART_TOOLTIP,
  chartDay,
} from "@/components/dashboard/chart";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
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
        const r = await fetch(url);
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
        const response = await fetch(
          `/api/metrics/repos?days=90${accountParam}`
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
        const response = await fetch(url);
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
    if (contributionRangeDays(customFrom, customTo) > MAX_CUSTOM_RANGE_DAYS) {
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

  const formatDay = chartDay(locale);
  const series = hasFriendData
    ? [
        {
          key: "you",
          color: "var(--c-cyan)",
          name: t("commitsChart.youSeries"),
        },
        { key: "friend", color: "var(--c-gold)", name: `${compareUser}` },
      ]
    : [
        {
          key: compareMode ? "you" : "commits",
          color: "var(--c-cyan)",
          name: t("commitsChart.title"),
        },
      ];

  const chip = "nd-line nd-chip";

  return (
    <Widget
      id="contribution-activity"
      tone="var(--c-cyan)"
      busy={loading}
      title={
        compareMode && compareUser
          ? t("commitsChart.compareTitle", { user: compareUser })
          : t("commitsChart.title")
      }
      controls={
        <>
          <span className={`${chip} dash-select`}>
            <select
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              aria-label="Filter by repository"
            >
              <option value="all">{t("commitsChart.allRepos")}</option>
              {repoOptions.map((r) => (
                <option key={r} value={r}>
                  {r.split("/")[1]}
                </option>
              ))}
            </select>
          </span>

          <div
            className="dash-choice"
            role="group"
            aria-label={t("commitsChart.rangeGroupAria")}
          >
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                onClick={() => handleRangeChange(r.days)}
                aria-label={t("commitsChart.rangeAria", { days: r.days })}
                aria-pressed={days === r.days && !customLabel}
                className={chip}
              >
                {r.label}
              </button>
            ))}
            <div className="relative" ref={popoverRef}>
              <button
                type="button"
                onClick={() => setShowPopover((v) => !v)}
                aria-label={
                  customLabel
                    ? t("commitsChart.customAriaWithLabel", {
                        label: customLabel,
                      })
                    : t("commitsChart.customAria")
                }
                aria-expanded={showPopover}
                data-on={customLabel ? "" : undefined}
                className={chip}
              >
                {customLabel ?? t("commitsChart.customButton")}
              </button>

              {showPopover && (
                <div
                  ref={popoverBoxRef}
                  className="nd-panel dash-popover ![--line:var(--c-cyan)]"
                >
                  <p className="nd-h3">{t("commitsChart.customTitle")}</p>
                  <label>
                    {t("commitsChart.startDate")}
                    <span className="nd-field">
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
                      />
                    </span>
                  </label>
                  <label>
                    {t("commitsChart.endDate")}
                    <span className="nd-field">
                      <input
                        type="date"
                        value={customTo}
                        max={today}
                        onChange={(e) => setCustomTo(e.target.value)}
                      />
                    </span>
                  </label>
                  {customError && (
                    <p role="alert" className="text-[var(--destructive)]">
                      {customError}
                    </p>
                  )}
                  <div className="nd-row">
                    <button
                      type="button"
                      onClick={handleCustomApply}
                      className="nd-btn"
                    >
                      {t("commitsChart.apply")}
                    </button>
                    {customLabel && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomLabel(null);
                          setCustomFrom("");
                          setCustomTo("");
                          setAppliedFrom("");
                          setAppliedTo("");
                          setCustomError(null);
                          setShowPopover(false);
                        }}
                        className="nd-btn nd-btn-alt"
                      >
                        {t("commitsChart.clear")}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {(loading || displayData.length > 0) && !error && (
            <div
              role="group"
              aria-label={t("commitsChart.chartTypeAria")}
              className="dash-choice [&>*]:![--line:var(--c-purple)]"
            >
              {charts.map((chart) => (
                <button
                  key={chart.key}
                  type="button"
                  onClick={() => setChartType(chart.key)}
                  aria-pressed={chartType === chart.key}
                  className={chip}
                >
                  {t(`commitsChart.${chart.labelKey}`)}
                </button>
              ))}
            </div>
          )}

          {compareMode && (
            <button
              type="button"
              onClick={handleClearCompare}
              aria-label={t("commitsChart.clearCompareAria")}
              className={`${chip} ![--line:var(--c-gold)]`}
            >
              {t("commitsChart.clear")}
            </button>
          )}
        </>
      }
    >
      {compareMode && compareError && <p role="status">{compareError}</p>}
      {compareMode && compareLoading && (
        <p role="status">{t("commitsChart.loadingFriend")}</p>
      )}

      {loading ? (
        <div role="status" className="dash-wait h-[300px]">
          <span className="sr-only">Loading {t("commitsChart.title")}…</span>
        </div>
      ) : error ? (
        <WidgetMessage error>
          <p>
            {error} {t("commitsChart.tryRefreshing")}
          </p>
        </WidgetMessage>
      ) : displayData.length === 0 ? (
        <WidgetMessage>
          <p>{t("commitsChart.emptyState", { days })}</p>
        </WidgetMessage>
      ) : (
        <div className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={displayData} barCategoryGap="14%">
              <CartesianGrid {...CHART_GRID} />
              <XAxis
                {...CHART_AXIS}
                dataKey={compareMode ? "date" : "day"}
                tickFormatter={formatDay}
                minTickGap={36}
              />
              <YAxis {...CHART_AXIS} allowDecimals={false} width={40} />
              <Tooltip
                {...CHART_TOOLTIP}
                trigger={tooltipTrigger}
                labelFormatter={formatDay}
              />
              {hasFriendData && <Legend iconType="square" />}
              {series.map(({ key, color, name }) =>
                chartType === "bar" ? (
                  <Bar
                    key={key}
                    dataKey={key}
                    name={name}
                    fill={color}
                    shape={<BlockBar />}
                    isAnimationActive={false}
                  />
                ) : chartType === "line" ? (
                  <Line
                    key={key}
                    type="step"
                    dataKey={key}
                    name={name}
                    stroke={color}
                    strokeWidth={4}
                    dot={false}
                  />
                ) : (
                  <Area
                    key={key}
                    type="step"
                    dataKey={key}
                    name={name}
                    stroke={color}
                    strokeWidth={4}
                    fill={color}
                    fillOpacity={hasFriendData ? 0.35 : 1}
                  />
                )
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {!loading && !error && (
        <p className="mt-4 flex flex-wrap justify-between gap-x-6 gap-y-1">
          <span>
            {compareMode
              ? compareUser &&
                !compareLoading &&
                !compareError &&
                t("commitsChart.comparingWith", { user: compareUser })
              : t("commitsChart.totalCommits", { count: totalCommits })}
          </span>
          {partialReason && !compareMode && (
            <span role="status">
              {t("commitsChart.partialHistory", { reason: partialReason })}
            </span>
          )}
          {!compareMode && <span>{updatedLabel}</span>}
        </p>
      )}

      {!compareMode && (
        <CommitSearchPanel commits={commits} loading={loading} />
      )}
    </Widget>
  );
}
