"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import DailyBreakdownSheet from "@/components/DailyBreakdownSheet";
import { getContributionInsights } from "@/lib/contribution-insights";
import {
  contributionRangeDays,
  MAX_CUSTOM_RANGE_DAYS,
} from "@/lib/contribution-range";
import { useAccount } from "@/components/AccountContext";
import CustomRange from "@/components/dashboard/CustomRange";
import Facts from "@/components/dashboard/Facts";
import HeatmapColors from "@/components/dashboard/HeatmapColors";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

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
  repoLanguages?: Record<string, string[]>;
}

interface HeatmapCell {
  date: Date;
  dateKey: string;
  count: number;
  inRange: boolean;
}

const DEFAULT_DAYS = 365;
const CELL_SIZE = 16;
const CELL_GAP = 3;
const LABEL_WIDTH = 48;
const HEADER_HEIGHT = 26;

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const PRESET_RANGES = [
  { key: "30d", days: 30 },
  { key: "90d", days: 90 },
  { key: "6mo", days: 180 },
  { key: "1yr", days: 365 },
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
  const hq = useTranslations("hq");
  const locale = useLocale();

  const { selectedAccount } = useAccount();
  const [data, setData] = useState<Record<string, number>>({});
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [repoLanguages, setRepoLanguages] = useState<Record<string, string[]>>(
    {}
  );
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
    if (contributionRangeDays(customFrom, customTo) > MAX_CUSTOM_RANGE_DAYS) {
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
    params.set("includeRepoLanguages", "1");
    if (selectedAccount) {
      params.set("accountId", selectedAccount);
    }

    // Reset filters when range/account changes
    setSelectedRepo("all");
    setSelectedLanguage("all");

    fetch(`/api/metrics/contributions?${params.toString()}`)
      .then((response) => {
        if (!response.ok) throw new Error("API error");
        return response.json() as Promise<ContributionResponse>;
      })
      .then((contribResult) => {
        if (!active) return;
        setData(contribResult.data ?? {});
        setCommits(contribResult.commits ?? []);
        setRepoLanguages(contribResult.repoLanguages ?? {});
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
  }, [currentFrom, currentTo, selectedAccount, t, timezone]);

  const { themeConfig } = useHeatmapTheme();

  const displayDays = useMemo(() => {
    if (customLabel && appliedFrom && appliedTo) {
      return contributionRangeDays(appliedFrom, appliedTo);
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
  const uniqueLanguages = useMemo(
    () => Array.from(new Set(Object.values(repoLanguages).flat())).sort(),
    [repoLanguages]
  );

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
        const repoLangs = repoLanguages[commit.repo.toLowerCase()] ?? [];
        if (!repoLangs.includes(selectedLanguage)) {
          return;
        }
      }

      counts[commit.date] = (counts[commit.date] ?? 0) + 1;
    });

    return counts;
  }, [data, commits, repoLanguages, selectedRepo, selectedLanguage]);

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
      insights: getContributionInsights(days, timezone),
    };
  }, [cells, timezone]);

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

  const dayUnit = (count: number) =>
    `${count} ${count === 1 ? t("insights.dayUnit") : t("insights.daysUnit")}`;
  const trend = {
    Increasing: {
      text: t("insights.trendIncreasing"),
      color: "var(--c-green)",
    },
    Decreasing: { text: t("insights.trendDecreasing"), color: "var(--c-red)" },
    Stable: { text: t("insights.trendStable"), color: undefined },
  }[insights.monthlyTrend];
  const facts = [
    {
      label: t("insights.mostProductiveDay"),
      value: localizedWeekday,
      note: t("insights.mostProductiveDayDesc"),
      color: "var(--c-green)",
    },
    {
      label: t("insights.bestMonth"),
      value: localizedBestMonth,
      note: t("insights.bestMonthDesc", { commits: insights.bestMonthTotal }),
      color: "var(--c-cyan)",
    },
    {
      label: t("insights.longestStreak"),
      value: dayUnit(insights.longestStreak),
      note: t("insights.longestStreakDesc"),
      color: "var(--c-orange)",
    },
    {
      label: t("insights.avgWeekly"),
      value: insights.averageWeeklyContributions.toLocaleString(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      note: t("insights.avgWeeklyDesc"),
      color: "var(--c-gold)",
    },
    {
      label: t("insights.monthlyTrend"),
      value: trend.text,
      note: t("insights.monthlyTrendDesc"),
      color: trend.color,
    },
    {
      label: t("insights.longestInactive"),
      value: dayUnit(insights.longestInactivePeriod),
      note: t("insights.longestInactiveDesc"),
      color: "var(--c-red)",
    },
  ];

  return (
    <Widget
      title={t("title")}
      tone="var(--c-cyan)"
      busy={loading}
      controls={
        <>
          <div
            className="dash-choice"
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
                className="nd-line nd-chip"
              >
                {hq(`range.${r.key}`)}
              </button>
            ))}
            <CustomRange
              open={showPopover}
              onToggle={() => setShowPopover((v) => !v)}
              boxRef={popoverRef}
              chip={customLabel ?? t("customButton")}
              chipLabel={
                customLabel
                  ? `${t("customPopoverTitle")}: ${customLabel}`
                  : t("customButton")
              }
              active={customLabel !== null}
              title={t("customPopoverTitle")}
              from={customFrom}
              to={customTo}
              max={formatDateKey(new Date())}
              onFrom={setCustomFrom}
              onTo={setCustomTo}
              error={customError}
              onApply={handleCustomApply}
              labels={{
                start: t("startDate"),
                end: t("endDate"),
                apply: t("apply"),
              }}
            />
          </div>

          <span className="nd-line nd-chip dash-select">
            <select
              value={selectedRepo}
              onChange={(e) => setSelectedRepo(e.target.value)}
              aria-label={t("filterRepoAria")}
            >
              <option value="all">{t("allRepos")}</option>
              {uniqueRepos.map((repo) => (
                <option key={repo} value={repo}>
                  {repo.split("/")[1] ?? repo}
                </option>
              ))}
            </select>
          </span>
          <span className="nd-line nd-chip dash-select">
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              aria-label={t("filterLangAria")}
            >
              <option value="all">{t("allLangs")}</option>
              {uniqueLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </span>
        </>
      }
    >
      {loading ? (
        <div className="dash-wait h-[190px]" />
      ) : error ? (
        <WidgetMessage error>
          <p>
            {error} {t("refreshPrompt")}
          </p>
        </WidgetMessage>
      ) : (
        <>
          <div
            ref={scrollerRef}
            className="overflow-x-auto pb-3 scrollbar-thin"
            role="img"
            aria-label={heatmapSummary}
          >
            <div
              className="flex flex-col gap-1"
              style={{ width: `${totalGridWidth}px` }}
            >
              <div
                className="relative w-full text-[15px]"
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
                  if (availableWidth < 32) return null;

                  return (
                    <div
                      key={`${marker.label}-${marker.weekIndex}`}
                      className="absolute top-0 truncate"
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

              <div className="grid items-center" style={gridStyle}>
                {dayLabels.map((label, rowIndex) => (
                  <div
                    key={label}
                    className="flex items-center justify-end pr-2 text-[15px]"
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
                      className={`group dash-cell h-4 w-4 disabled:opacity-20 ${
                        cell.inRange ? "opacity-100" : "opacity-40"
                      }`}
                      style={{
                        gridRow: dayIndex + 1,
                        gridColumn: weekIndex + 2,
                        backgroundColor: isFuture
                          ? "transparent"
                          : getHeatmapColor(cell.count),
                      }}
                    >
                      {!isFuture && (
                        <span
                          className="dash-tip"
                          data-below={showTooltipBelow || undefined}
                          data-right={isNearRightEdge || undefined}
                          data-left={weekIndex < 8 || undefined}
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

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p>
              {t("commitsShown", {
                commits: totalCommits,
                days: displayDays,
              })}
            </p>
            {updatedLabel && <p>{updatedLabel}</p>}
          </div>
          <HeatmapColors
            label={t("themeGroupAria")}
            names={{
              default: t("themeDefault"),
              "colour-blind-friendly": t("themeColourBlind"),
              theme: t("themeCustom"),
            }}
            less={t("legendLess")}
            more={t("legendMore")}
          />

          <div
            role="region"
            aria-label={t("insights.panelAria")}
            className="mt-10"
          >
            {inRangeDays.length === 0 ? (
              <p>{t("insights.noData")}</p>
            ) : (
              <Facts facts={facts} />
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
        repoLanguages={repoLanguages}
      />
    </Widget>
  );
}
