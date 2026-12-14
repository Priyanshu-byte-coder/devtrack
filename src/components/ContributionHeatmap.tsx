"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import DailyBreakdownSheet from "@/components/DailyBreakdownSheet";
import { getContributionInsights } from "@/lib/contribution-insights";
import {
  Calendar,
  TrendingUp,
  Zap,
  Clock,
  Award,
  BarChart2,
  Filter,
} from "lucide-react";
import { useAccount } from "@/components/AccountContext";
import { SkeletonBlock } from "./WidgetSkeleton";
import { arcadeTabClass, arcadeToggleBarClass } from "@/components/ui/arcade";

interface ContributionHeatmapProps {
  days?: number;
}

interface CommitItem {
  sha: string;
  message: string;
  date: string;
  repo: string;
  url: string;
}

interface ContributionResponse {
  days: number;
  total: number;
  data: Record<string, number>;
  commits: CommitItem[];
}

interface RepoLanguage {
  name: string;
  bytes: number;
  percentage: number;
}

interface RepoSummary {
  name: string;
  commits: number;
  description: string | null;
  url: string;
  languages?: RepoLanguage[];
}

interface ReposApiResponse {
  repos: RepoSummary[];
}

interface HeatmapCell {
  date: Date;
  dateKey: string;
  count: number;
  inRange: boolean;
}

const DEFAULT_DAYS = 365;
const CELL_SIZE = 14;
const CELL_GAP = 3;
const LABEL_WIDTH = 48;
const HEADER_HEIGHT = 20;

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const PRESET_RANGES = [
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "6mo", days: 180 },
  { label: "1yr", days: 365 },
] as const;

function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Local midnight of a "YYYY-MM-DD" key. `new Date("YYYY-MM-DD")` is UTC
 * midnight, which is still the previous day anywhere west of UTC.
 */
function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function buildHeatmap(
  days: number,
  contributions: Record<string, number>,
  fromDate?: string,
  toDate?: string
) {
  let endDate: Date;
  let startDate: Date;

  if (fromDate && toDate) {
    // Use provided custom date range
    endDate = parseDateKey(toDate);
    endDate.setHours(23, 59, 59, 999);
    startDate = parseDateKey(fromDate);
  } else {
    // Calculate from N days ago until today
    endDate = new Date();
    endDate.setHours(23, 59, 59, 999);
    startDate = new Date(endDate);
    startDate.setDate(endDate.getDate() - (days - 1));
    startDate.setHours(0, 0, 0, 0);
  }

  const firstWeekStart = new Date(startDate);
  firstWeekStart.setDate(startDate.getDate() - startDate.getDay());
  firstWeekStart.setHours(0, 0, 0, 0);

  const lastWeekEnd = new Date(endDate);
  lastWeekEnd.setDate(endDate.getDate() + (6 - endDate.getDay()));
  lastWeekEnd.setHours(23, 59, 59, 999);

  const cells: HeatmapCell[] = [];
  const cursor = new Date(firstWeekStart);

  while (cursor <= lastWeekEnd) {
    const dateKey = formatDateKey(cursor);
    cells.push({
      date: new Date(cursor),
      dateKey,
      count: contributions[dateKey] ?? 0,
      inRange: cursor >= startDate && cursor <= endDate,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  return cells;
}

export default function ContributionHeatmap({
  days = DEFAULT_DAYS,
}: ContributionHeatmapProps) {
  const t = useTranslations("activity.contributionHeatmap");
  const locale = useLocale();

  const { selectedAccount } = useAccount();
  const [data, setData] = useState<Record<string, number>>({});
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [reposData, setReposData] = useState<RepoSummary[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string>("all");
  const [selectedLanguage, setSelectedLanguage] = useState<string>("all");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const updatedLabel = useMinutesAgo(lastUpdated);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const handleCloseSheet = useCallback(() => setSelectedDate(null), []);

  const monthFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "short" }),
    [locale]
  );

  const dayLabels = useMemo(
    () => [
      t("days.sun"),
      t("days.mon"),
      t("days.tue"),
      t("days.wed"),
      t("days.thu"),
      t("days.fri"),
      t("days.sat"),
    ],
    [t]
  );

  // Range state
  const [selectedDays, setSelectedDays] = useState(days);
  const [showPopover, setShowPopover] = useState(false);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [customLabel, setCustomLabel] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Load persisted range preference
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("devtrack:heatmap-range");
        if (
          stored === "30" ||
          stored === "90" ||
          stored === "180" ||
          stored === "365"
        ) {
          setSelectedDays(Number(stored));
        } else {
          localStorage.setItem("devtrack:heatmap-range", String(days));
        }
      } catch (e) {
        setSelectedDays(days);
      }
    }
  }, [days]);

  // Handle popover dismiss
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

  const handleRangeChange = (newDays: number) => {
    setSelectedDays(newDays);
    setCustomLabel(null);
    setCustomFrom("");
    setCustomTo("");
    setAppliedFrom("");
    setAppliedTo("");
    setCustomError(null);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("devtrack:heatmap-range", String(newDays));
      } catch (e) {}
    }
  };

  const handleCustomApply = () => {
    setCustomError(null);
    const today = formatDateKey(new Date());

    if (!customFrom || !customTo) {
      setCustomError(t("errors.selectBoth"));
      return;
    }
    if (customFrom > customTo) {
      setCustomError(t("errors.startBeforeEnd"));
      return;
    }
    if (customTo > today) {
      setCustomError(t("errors.futureDate"));
      return;
    }
    const msPerDay = 1000 * 60 * 60 * 24;
    const diff =
      (new Date(customTo).getTime() - new Date(customFrom).getTime()) /
      msPerDay;
    if (diff > 365 * 2) {
      setCustomError(t("errors.maxRange"));
      return;
    }

    const fmt = (d: string) =>
      parseDateKey(d).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
      });

    setAppliedFrom(customFrom);
    setAppliedTo(customTo);
    setCustomLabel(`${fmt(customFrom)} - ${fmt(customTo)}`);
    setShowPopover(false);
  };

  const currentFrom = customLabel
    ? appliedFrom
    : (() => {
        const endDate = new Date();
        const startDate = new Date(endDate);
        startDate.setDate(endDate.getDate() - (selectedDays - 1));
        return formatDateKey(startDate);
      })();

  const currentTo = customLabel ? appliedTo : formatDateKey(new Date());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    params.set("from", currentFrom);
    params.set("to", currentTo);
    params.set("timezone", timezone);
    if (selectedAccount) {
      params.set("accountId", selectedAccount);
    }

    // Reset filters when range/account changes
    setSelectedRepo("all");
    setSelectedLanguage("all");

    Promise.all([
      fetch(`/api/metrics/contributions?${params.toString()}`).then(
        (response) => {
          if (!response.ok) throw new Error("API error");
          return response.json() as Promise<ContributionResponse>;
        }
      ),
      fetch(
        `/api/metrics/repos?days=${selectedDays}${selectedAccount ? `&accountId=${encodeURIComponent(selectedAccount)}` : ""}`
      ).then((response) => {
        if (!response.ok) throw new Error("API error");
        return response.json() as Promise<ReposApiResponse>;
      }),
    ])
      .then(([contribResult, reposResult]) => {
        if (!active) return;
        setData(contribResult.data ?? {});
        setCommits(contribResult.commits ?? []);
        setReposData(reposResult.repos ?? []);
        setLastUpdated(new Date());
      })
      .catch((err) => {
        if (!active) return;
        setError(t("errorLoading"));
        console.error("Error loading heatmap data:", err);
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentFrom, currentTo, selectedDays, selectedAccount, t, timezone]);

  const { themeConfig, theme, setTheme } = useHeatmapTheme();

  const displayDays = useMemo(() => {
    if (customLabel && appliedFrom && appliedTo) {
      const msPerDay = 1000 * 60 * 60 * 24;
      return (
        Math.ceil(
          (new Date(appliedTo).getTime() - new Date(appliedFrom).getTime()) /
            msPerDay
        ) + 1
      );
    }
    return selectedDays;
  }, [customLabel, appliedFrom, appliedTo, selectedDays]);

  // Extract unique repositories
  const uniqueRepos = useMemo(() => {
    const reposSet = new Set<string>();
    commits.forEach((c) => {
      if (c.repo) reposSet.add(c.repo);
    });
    return Array.from(reposSet).sort();
  }, [commits]);

  // Extract unique languages
  const uniqueLanguages = useMemo(() => {
    const langsSet = new Set<string>();
    reposData.forEach((repo) => {
      repo.languages?.forEach((l) => {
        if (l.name) langsSet.add(l.name);
      });
    });
    return Array.from(langsSet).sort();
  }, [reposData]);

  // Map each repo to its languages for quick lookup
  const repoLanguagesMap = useMemo(() => {
    const map = new Map<string, string[]>();
    reposData.forEach((repo) => {
      const langs = repo.languages?.map((l) => l.name) ?? [];
      map.set(repo.name, langs);
    });
    return map;
  }, [reposData]);

  // Compute filtered dataset
  const filteredData = useMemo(() => {
    if (selectedRepo === "all" && selectedLanguage === "all") {
      return data;
    }

    const counts: Record<string, number> = {};
    commits.forEach((commit) => {
      // 1. Filter by repo
      if (selectedRepo !== "all" && commit.repo !== selectedRepo) {
        return;
      }
      // 2. Filter by language
      if (selectedLanguage !== "all") {
        const repoLangs = repoLanguagesMap.get(commit.repo) ?? [];
        if (!repoLangs.includes(selectedLanguage)) {
          return;
        }
      }

      counts[commit.date] = (counts[commit.date] ?? 0) + 1;
    });

    return counts;
  }, [data, commits, repoLanguagesMap, selectedRepo, selectedLanguage]);

  const cells = useMemo(
    () =>
      buildHeatmap(
        displayDays,
        filteredData,
        customLabel ? appliedFrom : undefined,
        customLabel ? appliedTo : undefined
      ),
    [displayDays, filteredData, customLabel, appliedFrom, appliedTo]
  );
  const weekCount = Math.ceil(cells.length / 7);
  const maxCommits = Math.max(...cells.map((cell) => cell.count), 1);
  // 100% MATHEMATICALLY PRECISE MONTH TRACKING SYSTEM
  const monthMarkers = useMemo(() => {
    const markers: Array<{ label: string; weekIndex: number }> = [];
    const seenMonths = new Set<string>();

    for (let w = 0; w < weekCount; w++) {
      const weekCells = cells.slice(w * 7, (w + 1) * 7);

      for (const cell of weekCells) {
        if (!cell.inRange) continue;

        const currentMonth = cell.date.getMonth();
        const currentYear = cell.date.getFullYear();
        const monthKey = `${currentYear}-${currentMonth}`;

        if (!seenMonths.has(monthKey)) {
          seenMonths.add(monthKey);

          markers.push({
            label: monthFormatter.format(cell.date),
            weekIndex: w,
          });
          break; // Move immediately to scanning the next column track block
        }
      }
    }
    return markers;
  }, [cells, weekCount, monthFormatter]);

  // Shared matrix geometries matching baseline canvas dimensions
  const totalGridWidth =
    LABEL_WIDTH + weekCount * CELL_SIZE + (weekCount - 1) * CELL_GAP;

  // On narrow screens the grid scrolls; open on the most recent weeks, not the oldest.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  }, [totalGridWidth, loading]);

  const gridStyle = {
    gridTemplateColumns: `${LABEL_WIDTH}px repeat(${weekCount}, ${CELL_SIZE}px)`,
    gridTemplateRows: `repeat(7, ${CELL_SIZE}px)`,
    columnGap: `${CELL_GAP}px`,
    rowGap: `${CELL_GAP}px`,
  } as const;

  const today = new Date();
  const getHeatmapColor = (count: number) => {
    if (count === 0) return themeConfig.missed;

    const normalized = count / maxCommits;

    if (normalized <= 0.25) {
      return themeConfig.levelOne;
    }

    if (normalized <= 0.5) {
      return themeConfig.levelTwo;
    }

    if (normalized <= 0.75) {
      return themeConfig.levelThree;
    }

    return themeConfig.levelFour;
  };
  const totalCommits = cells
    .filter((cell) => cell.inRange)
    .reduce((total, cell) => total + cell.count, 0);
  const { inRangeDays, insights } = useMemo(() => {
    const days = cells
      .filter((cell) => cell.inRange)
      .map((cell) => ({
        date: cell.date,
        dateKey: cell.dateKey,
        count: cell.count,
      }));
    return {
      inRangeDays: days,
      insights: getContributionInsights(days),
    };
  }, [cells]);

  const heatmapSummary = t("commitsSummary", {
    commits: totalCommits,
    days: displayDays,
  });

  const localizedWeekday = useMemo(() => {
    const WEEKDAY_INDICES: Record<string, number> = {
      Sunday: 0,
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6,
    };
    const idx = WEEKDAY_INDICES[insights.mostProductiveWeekday];
    if (idx !== undefined) {
      const d = new Date(2023, 0, 1 + idx);
      return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(d);
    }
    return insights.mostProductiveWeekday;
  }, [insights.mostProductiveWeekday, locale]);

  const localizedBestMonth = useMemo(() => {
    if (!insights.bestMonth || insights.bestMonth === "N/A") return "N/A";
    const parts = insights.bestMonth.split(" ");
    if (parts.length === 2) {
      const MONTH_NAMES = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ];
      const monthIdx = MONTH_NAMES.indexOf(parts[0]);
      const year = parseInt(parts[1], 10);
      if (monthIdx !== -1 && !isNaN(year)) {
        return new Intl.DateTimeFormat(locale, {
          month: "long",
          year: "numeric",
        }).format(new Date(year, monthIdx, 1));
      }
    }
    return insights.bestMonth;
  }, [insights.bestMonth, locale]);

  return (
    <div className="w-full overflow-hidden px-frame bg-[var(--card)] p-4 sm:p-6">
      <div className="mb-4 flex flex-col items-start justify-between gap-3">
        <div className="w-full">
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("title")}
          </h2>
          <p className="text-xs text-[var(--muted-foreground)]">
            {customLabel
              ? `${customLabel}`
              : t("subtitle", { days: selectedDays })}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-3 sm:gap-4">
          {/* Range buttons */}
          <div
            className={arcadeToggleBarClass}
            role="group"
            aria-label={t("rangeGroupAria")}
          >
            {PRESET_RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                onClick={() => handleRangeChange(r.days)}
                aria-label={t("showRangeAria", { days: r.days })}
                aria-pressed={selectedDays === r.days && !customLabel}
                className={arcadeTabClass(
                  selectedDays === r.days && !customLabel
                )}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Keep the picker in the card's flow on narrow screens. */}
          <div className="contents sm:relative sm:block" ref={popoverRef}>
            <div className={arcadeToggleBarClass}>
              <button
                type="button"
                onClick={() => setShowPopover((v) => !v)}
                aria-label={
                  customLabel
                    ? `${t("customPopoverTitle")}: ${customLabel}`
                    : t("customButton")
                }
                aria-expanded={showPopover}
                className={arcadeTabClass(Boolean(customLabel))}
              >
                {customLabel ?? t("customButton")}
              </button>
            </div>

            {showPopover && (
              <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-lg sm:absolute sm:right-0 sm:top-full sm:z-50 sm:mt-1.5 sm:w-72">
                <p className="text-sm font-medium text-[var(--foreground)] mb-3">
                  {t("customPopoverTitle")}
                </p>
                <div className="flex flex-col gap-2">
                  <label className="text-xs text-[var(--muted-foreground)]">
                    {t("startDate")}
                    <input
                      type="date"
                      value={customFrom}
                      max={formatDateKey(new Date())}
                      onChange={(e) => {
                        setCustomFrom(e.target.value);
                        if (!customTo) {
                          setCustomTo(formatDateKey(new Date()));
                        }
                      }}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
                    />
                  </label>
                  <label className="text-xs text-[var(--muted-foreground)]">
                    {t("endDate")}
                    <input
                      type="date"
                      value={customTo}
                      max={formatDateKey(new Date())}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
                    />
                  </label>
                  {customError && (
                    <p className="text-xs text-[var(--destructive)]">
                      {customError}
                    </p>
                  )}
                  <button
                    onClick={handleCustomApply}
                    className="mt-2 w-full rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--background)] transition-opacity hover:opacity-90 active:scale-95"
                  >
                    {t("apply")}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div
            className={arcadeToggleBarClass}
            role="group"
            aria-label={t("themeGroupAria")}
          >
            <button
              type="button"
              onClick={() => setTheme("default")}
              aria-pressed={theme === "default"}
              style={
                theme === "default"
                  ? { backgroundColor: themeConfig.accent, color: "#fff" }
                  : undefined
              }
              className="m-1 px-2.5 py-1.5 font-pixel text-[10px] uppercase tracking-[0.08em] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              {t("themeDefault")}
            </button>
            <button
              type="button"
              onClick={() => setTheme("colour-blind-friendly")}
              aria-pressed={theme === "colour-blind-friendly"}
              style={
                theme === "colour-blind-friendly"
                  ? { backgroundColor: themeConfig.accent, color: "#fff" }
                  : undefined
              }
              className="m-1 px-2.5 py-1.5 font-pixel text-[10px] uppercase tracking-[0.08em] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              {t("themeColourBlind")}
            </button>
            <button
              type="button"
              onClick={() => setTheme("theme")}
              aria-pressed={theme === "theme"}
              style={
                theme === "theme"
                  ? {
                      backgroundColor: themeConfig.accent,
                      color: "var(--card)",
                    }
                  : undefined
              }
              className="m-1 px-2.5 py-1.5 font-pixel text-[10px] uppercase tracking-[0.08em] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              {t("themeCustom")}
            </button>
          </div>

          {/* Repository and Language Filters */}
          <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--border)] pt-2 mt-1 w-full sm:border-t-0 sm:border-l sm:pt-0 sm:mt-0 sm:pl-4 sm:w-auto">
            <div className="flex items-center gap-1 text-[11px] text-[var(--muted-foreground)]">
              <Filter className="h-3 w-3" />
              <span>{t("filterLabel")}</span>
            </div>

            <select
              value={selectedRepo}
              onChange={(e) => setSelectedRepo(e.target.value)}
              className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-xs text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] hover:border-muted-foreground transition-colors max-w-[150px] truncate"
              aria-label={t("filterRepoAria")}
            >
              <option value="all">{t("allRepos")}</option>
              {uniqueRepos.map((repo) => (
                <option key={repo} value={repo}>
                  {repo.split("/")[1] ?? repo}
                </option>
              ))}
            </select>

            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-xs text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] hover:border-muted-foreground transition-colors"
              aria-label={t("filterLangAria")}
            >
              <option value="all">{t("allLangs")}</option>
              {uniqueLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Legend - Less / More */}
        <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <span>{t("legendLess")}</span>
          <div className="flex items-center gap-1">
            {[
              0,
              Math.ceil(maxCommits * 0.25),
              Math.ceil(maxCommits * 0.5),
              Math.ceil(maxCommits * 0.75),
              maxCommits,
            ].map((count, index) => {
              const swatch = getHeatmapColor(count);
              return (
                <span
                  key={index} // <-- Changed from count to index
                  className="h-3 w-3 rounded-sm border"
                  style={{
                    backgroundColor: swatch,
                    borderColor: themeConfig.border,
                  }}
                />
              );
            })}
          </div>
          <span>{t("legendMore")}</span>
        </div>
      </div>

      {loading ? (
        <SkeletonBlock className="h-[300px] w-full rounded-lg" />
      ) : error ? (
        <div className="flex h-[180px] items-center rounded-lg border border-destructive/30 bg-destructive/10 px-4">
          <p className="text-sm text-[var(--destructive)]">
            {error} {t("refreshPrompt")}
          </p>
        </div>
      ) : (
        <>
          <div
            ref={scrollerRef}
            className="overflow-x-auto pb-2 scrollbar-thin"
            role="img"
            aria-label={heatmapSummary}
          >
            <div
              className="mx-auto flex flex-col gap-1"
              style={{ width: `${totalGridWidth}px` }}
            >
              {/* MATHEMATICAL COORDINATE TIMELINE HEADER BANNER CONTAINER */}
              <div
                className="relative w-full text-[11px] font-semibold text-[var(--foreground)]"
                style={{ height: `${HEADER_HEIGHT}px` }}
              >
                {monthMarkers.map((marker, idx) => {
                  const absoluteLeftOffset =
                    LABEL_WIDTH + marker.weekIndex * (CELL_SIZE + CELL_GAP);
                  const nextMarker = monthMarkers[idx + 1];
                  const nextOffset = nextMarker
                    ? LABEL_WIDTH +
                      nextMarker.weekIndex * (CELL_SIZE + CELL_GAP)
                    : totalGridWidth;
                  const availableWidth = nextOffset - absoluteLeftOffset - 8;

                  return (
                    <div
                      key={`${marker.label}-${marker.weekIndex}`}
                      className="absolute top-0 truncate font-semibold"
                      style={{
                        left: `${absoluteLeftOffset}px`,
                        width: `${Math.max(0, availableWidth)}px`,
                        paddingRight: "4px",
                      }}
                      title={marker.label}
                    >
                      {marker.label}
                    </div>
                  );
                })}
              </div>

              {/* Grid System Area mapping identical columns */}
              <div className="grid items-center" style={gridStyle}>
                {dayLabels.map((label, rowIndex) => (
                  <div
                    key={label}
                    className="flex items-center justify-end pr-2 text-[10px] text-[var(--muted-foreground)]"
                    style={{
                      gridRow: rowIndex + 1,
                      gridColumn: 1,
                      opacity: rowIndex % 2 === 0 ? 1 : 0,
                    }}
                  >
                    {rowIndex % 2 === 0 ? label : ""}
                  </div>
                ))}

                {cells.map((cell, index) => {
                  const weekIndex = Math.floor(index / 7);
                  const dayIndex = index % 7;
                  const isFuture = cell.date > today;
                  const showTooltipBelow = dayIndex < 2;
                  const isNearRightEdge = weekIndex >= weekCount - 3;
                  const formattedDate = cell.date.toLocaleDateString(locale, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  });
                  const accessibleLabel = t("cellAria", {
                    commits: cell.count,
                    date: cell.dateKey,
                  });
                  const tooltip = t("cellAria", {
                    commits: cell.count,
                    date: formattedDate,
                  });

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      title={isFuture ? "" : tooltip}
                      aria-label={
                        isFuture
                          ? t("futureDateAria", { date: cell.dateKey })
                          : accessibleLabel
                      }
                      disabled={isFuture}
                      onClick={() => !isFuture && setSelectedDate(cell.dateKey)}
                      className={`group relative z-0 h-4 w-4 border transition-transform hover:z-20 hover:scale-110 focus:z-20 focus-visible:ring-2 focus-visible:ring-[var(--heatmap-focus-ring)] disabled:cursor-default disabled:opacity-20 ${
                        cell.inRange ? "opacity-100" : "opacity-40"
                      }`}
                      style={{
                        gridRow: dayIndex + 1,
                        gridColumn: weekIndex + 2,
                        backgroundColor: isFuture
                          ? "transparent"
                          : getHeatmapColor(cell.count),
                        borderColor: themeConfig.border,
                        ["--heatmap-focus-ring" as any]: themeConfig.accent,
                      }}
                    >
                      {!isFuture && (
                        <span
                          className={`pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-md bg-[var(--foreground)] px-2 py-1 text-[11px] text-[var(--background)] shadow-lg group-hover:block group-focus:block ${
                            showTooltipBelow
                              ? "top-full mt-2"
                              : "bottom-full mb-2"
                          } ${
                            isNearRightEdge
                              ? "right-0 translate-x-0"
                              : "left-1/2 -translate-x-1/2"
                          }`}
                        >
                          {tooltip}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Commits shown + Updated timestamp */}
          <div className="mt-4 flex items-center justify-between gap-4 text-xs text-[var(--muted-foreground)]">
            <p>
              {t("commitsShown", {
                commits: totalCommits,
                days: displayDays,
              })}
            </p>
            {updatedLabel && <p>{updatedLabel}</p>}
          </div>

          {/* Contribution Insights section */}
          <div className="mt-6 border-t border-[var(--border)] pt-6">
            <h3 className="mb-4 font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
              {t("insights.title")}
            </h3>

            {inRangeDays.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("insights.noData")}
              </p>
            ) : (
              <div
                className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4"
                role="region"
                aria-label={t("insights.panelAria")}
              >
                {/* Most Productive Weekday */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--accent)]">
                  <div className="flex items-center gap-2 mb-2">
                    <Calendar
                      className="h-4 w-4 text-accent"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.mostProductiveDay")}
                    </span>
                  </div>
                  <div>
                    <span className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                      {localizedWeekday}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                      {t("insights.mostProductiveDayDesc")}
                    </p>
                  </div>
                </div>

                {/* Average Weekly Contributions */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--success)]">
                  <div className="flex items-center gap-2 mb-2">
                    <BarChart2
                      className="h-4 w-4 text-success"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.avgWeekly")}
                    </span>
                  </div>
                  <div>
                    <span className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                      {insights.averageWeeklyContributions.toLocaleString(
                        locale,
                        { minimumFractionDigits: 1, maximumFractionDigits: 1 }
                      )}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                      {t("insights.avgWeeklyDesc")}
                    </p>
                  </div>
                </div>

                {/* Longest Contribution Streak */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--warning)]">
                  <div className="flex items-center gap-2 mb-2">
                    <Zap className="h-4 w-4 text-warning" aria-hidden="true" />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.longestStreak")}
                    </span>
                  </div>
                  <div>
                    <span className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                      {insights.longestStreak}{" "}
                      {insights.longestStreak === 1
                        ? t("insights.dayUnit")
                        : t("insights.daysUnit")}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                      {t("insights.longestStreakDesc")}
                    </p>
                  </div>
                </div>

                {/* Longest Inactive Period */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--destructive)]">
                  <div className="flex items-center gap-2 mb-2">
                    <Clock
                      className="h-4 w-4 text-destructive"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.longestInactive")}
                    </span>
                  </div>
                  <div>
                    <span className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                      {insights.longestInactivePeriod}{" "}
                      {insights.longestInactivePeriod === 1
                        ? t("insights.dayUnit")
                        : t("insights.daysUnit")}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                      {t("insights.longestInactiveDesc")}
                    </p>
                  </div>
                </div>

                {/* Monthly Contribution Trends */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--chart-7)]">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp
                      className="h-4 w-4 text-[var(--chart-7)]"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.monthlyTrend")}
                    </span>
                  </div>
                  <div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border ${
                        insights.monthlyTrend === "Increasing"
                          ? "bg-success/10 text-success border-success/20"
                          : insights.monthlyTrend === "Decreasing"
                            ? "bg-destructive/10 text-destructive border-destructive/20"
                            : "bg-accent/10 text-accent border-accent/20"
                      }`}
                    >
                      {insights.monthlyTrend === "Increasing"
                        ? t("insights.trendIncreasing")
                        : insights.monthlyTrend === "Decreasing"
                          ? t("insights.trendDecreasing")
                          : t("insights.trendStable")}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-2">
                      {t("insights.monthlyTrendDesc")}
                    </p>
                  </div>
                </div>

                {/* Best Contribution Month */}
                <div className="stat-cell flex flex-col justify-between p-4 [--stat-c:var(--chart-6)]">
                  <div className="flex items-center gap-2 mb-2">
                    <Award
                      className="h-4 w-4 text-[var(--chart-6)]"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
                      {t("insights.bestMonth")}
                    </span>
                  </div>
                  <div>
                    <span className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)] truncate block">
                      {localizedBestMonth}
                    </span>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                      {t("insights.bestMonthDesc", {
                        commits: insights.bestMonthTotal,
                      })}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <DailyBreakdownSheet
        date={selectedDate}
        timezone={timezone}
        accountId={selectedAccount}
        onClose={handleCloseSheet}
        heatmapData={filteredData}
        selectedRepo={selectedRepo}
        selectedLanguage={selectedLanguage}
        reposData={reposData}
      />
    </div>
  );
}
