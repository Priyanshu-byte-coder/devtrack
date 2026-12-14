"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { arcadeTabClass, arcadeToggleBarClass } from "@/components/ui/arcade";

const DEFAULT_DAYS = 90;

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const PRESET_RANGES = [
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "6mo", days: 180 },
  { label: "1yr", days: 365 },
] as const;

interface HourlyCell {
  day: number;
  hour: number;
  count: number;
  avg: number;
}

interface ProductiveHoursResponse {
  grid: HourlyCell[];
  peak: HourlyCell | null;
  total: number;
  days: number;
  timezone: string;
}

interface TooltipState {
  day: number;
  hour: number;
  avg: number;
  col: number;
  row: number;
}

function formatHour(h: number): string {
  if (h === 0) return "12am";
  if (h === 12) return "12pm";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function ProductiveHoursWidget() {
  const t = useTranslations("activity.productiveHours");
  const { selectedAccount } = useAccount();
  const locale = useLocale();
  const { themeConfig, theme, setTheme } = useHeatmapTheme();

  const dayLabels = useMemo(
    () => [
      t("days.Sun"),
      t("days.Mon"),
      t("days.Tue"),
      t("days.Wed"),
      t("days.Thu"),
      t("days.Fri"),
      t("days.Sat"),
    ],
    [t]
  );

  const dayFull = useMemo(
    () => [
      t("daysFull.Sunday"),
      t("daysFull.Monday"),
      t("daysFull.Tuesday"),
      t("daysFull.Wednesday"),
      t("daysFull.Thursday"),
      t("daysFull.Friday"),
      t("daysFull.Saturday"),
    ],
    [t]
  );

  const [grid, setGrid] = useState<HourlyCell[]>([]);
  const [peak, setPeak] = useState<HourlyCell | null>(null);
  const [totalCommits, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const updatedLabel = useMinutesAgo(lastUpdated);

  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const handleClearTooltip = useCallback(() => setTooltip(null), []);

  const [selectedDays, setSelectedDays] = useState(DEFAULT_DAYS);
  const [showPopover, setShowPopover] = useState(false);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [customLabel, setCustomLabel] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = localStorage.getItem("devtrack:productive-hours-range");
      const valid = ["30", "90", "180", "365"];
      if (stored && valid.includes(stored)) {
        setSelectedDays(Number(stored));
      }
    } catch {
      // localStorage unavailable — use default
    }
  }, []);

  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setContainerWidth(entry.contentRect.width);
    });
    ro.observe(el);
    setContainerWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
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

  const handleRangeChange = useCallback((newDays: number) => {
    setSelectedDays(newDays);
    setCustomLabel(null);
    setCustomFrom("");
    setCustomTo("");
    setAppliedFrom("");
    setAppliedTo("");
    setCustomError(null);
    try {
      localStorage.setItem("devtrack:productive-hours-range", String(newDays));
    } catch {}
  }, []);

  const handleCustomApply = useCallback(() => {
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
    const msPerDay = 1_000 * 60 * 60 * 24;
    const diff =
      (new Date(customTo).getTime() - new Date(customFrom).getTime()) /
      msPerDay;
    if (diff > 365 * 2) {
      setCustomError(t("errors.maxRange"));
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
  }, [customFrom, customTo, locale, t]);

  const { currentFrom, currentTo } = useMemo(() => {
    if (customLabel && appliedFrom && appliedTo) {
      return { currentFrom: appliedFrom, currentTo: appliedTo };
    }
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - (selectedDays - 1));
    return {
      currentFrom: formatDateKey(start),
      currentTo: formatDateKey(end),
    };
  }, [customLabel, appliedFrom, appliedTo, selectedDays]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const params = new URLSearchParams({
      from: currentFrom,
      to: currentTo,
      tz,
    });
    if (selectedAccount !== null) params.set("accountId", selectedAccount);

    fetch(`/api/metrics/productive-hours?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error("API error");
        return res.json();
      })
      .then((data: ProductiveHoursResponse) => {
        if (!active) return;
        setGrid(data.grid ?? []);
        setPeak(data.peak ?? null);
        setTotal(data.total ?? 0);
        setLastUpdated(new Date());
      })
      .catch(() => {
        if (!active) return;
        setError(t("errorLoading"));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentFrom, currentTo, selectedAccount, t]);

  const maxAvg = useMemo(() => Math.max(...grid.map((c) => c.avg), 1), [grid]);

  const getCellColor = useCallback(
    (avg: number): string => {
      if (avg === 0) return themeConfig.missed;
      const normalized = avg / maxAvg;
      if (normalized <= 0.25) return themeConfig.levelOne;
      if (normalized <= 0.5) return themeConfig.levelTwo;
      if (normalized <= 0.75) return themeConfig.levelThree;
      return themeConfig.levelFour;
    },
    [maxAvg, themeConfig]
  );

  const cellMap = useMemo(() => {
    const m = new Map<string, HourlyCell>();
    for (const cell of grid) m.set(`${cell.day}-${cell.hour}`, cell);
    return m;
  }, [grid]);

  const DAY_LABEL_WIDTH = 32;
  const CELL_GAP = 2;
  const availableWidth =
    containerWidth > 0 ? containerWidth - DAY_LABEL_WIDTH - 23 * CELL_GAP : 0;
  const CELL_SIZE = Math.max(
    10,
    availableWidth > 0 ? Math.floor(availableWidth / 24) : 14
  );

  const gridStyle = {
    gridTemplateColumns: `${DAY_LABEL_WIDTH}px repeat(24, 1fr)`,
    gridTemplateRows: `repeat(7, ${CELL_SIZE}px)`,
    columnGap: `${CELL_GAP}px`,
    rowGap: `${CELL_GAP}px`,
  } as const;

  return (
    <div ref={containerRef} className="px-frame bg-[var(--card)] p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
              {t("title")}
            </h2>
            <div className="group relative">
              <span
                className="flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-[var(--border)] text-[10px] text-[var(--muted-foreground)]"
                aria-label={t("aboutChart")}
              >
                ?
              </span>
              <div className="pointer-events-none absolute left-0 top-5 z-50 hidden w-64 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--muted-foreground)] shadow-lg group-hover:block">
                {t("chartDescription")}
              </div>
            </div>
          </div>
          <p className="text-sm text-[var(--muted-foreground)]">
            {customLabel ? customLabel : t("subtitle", { days: selectedDays })}
          </p>
        </div>

        {/* On narrow screens the wrapped controls row anchors the popover. */}
        <div className="relative flex w-full flex-wrap items-center gap-3 sm:w-auto sm:gap-4">
          {/* Preset range pills */}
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

          <div
            className={`sm:relative ${arcadeToggleBarClass}`}
            ref={popoverRef}
          >
            <button
              type="button"
              onClick={() => setShowPopover((v) => !v)}
              className={arcadeTabClass(Boolean(customLabel))}
              aria-label={customLabel ?? t("customButton")}
            >
              {customLabel ?? t("customButton")}
            </button>

            {showPopover && (
              <div className="absolute left-0 top-full z-50 mt-2 w-72 max-w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-lg sm:left-auto sm:right-0 sm:top-full sm:mt-1.5 sm:max-w-none">
                <p className="mb-3 text-sm font-medium text-[var(--foreground)]">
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
                    className="mt-2 w-full rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--background)] transition-opacity hover:opacity-90"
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
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <span>{t("legendLess")}</span>
          <div className="flex items-center gap-1">
            {[0, maxAvg * 0.25, maxAvg * 0.5, maxAvg * 0.75, maxAvg].map(
              (v, i) => (
                <span
                  key={i}
                  className="h-3 w-3 rounded-sm border"
                  style={{
                    backgroundColor: getCellColor(v),
                    borderColor: themeConfig.border,
                  }}
                />
              )
            )}
          </div>
          <span>{t("legendMore")}</span>
        </div>
      </div>

      {loading ? (
        <div className="h-[140px] animate-pulse rounded-lg bg-[var(--card-muted)]" />
      ) : error ? (
        <div className="flex h-[140px] items-center rounded-lg border border-destructive/30 bg-destructive/10 px-4">
          <p className="text-sm text-[var(--destructive)]">
            {error} {t("refreshPrompt")}
          </p>
        </div>
      ) : (
        <>
          <div className="w-full">
            <div className="w-full">
              {/* Hour axis labels — every 3 hours to avoid crowding */}
              <div
                className="mb-1 grid"
                style={{
                  gridTemplateColumns: `${DAY_LABEL_WIDTH}px repeat(24, 1fr)`,
                  columnGap: `${CELL_GAP}px`,
                }}
              >
                <div /> {/* spacer for day-label column */}
                {HOURS.map((h) => (
                  <div key={h} className="text-center">
                    {h % 3 === 0 ? (
                      <span className="text-[10px] font-medium text-[var(--muted-foreground)]">
                        {formatHour(h)}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>

              {/* 7 × 24 grid */}
              <div className="grid" style={gridStyle}>
                {/* Day-of-week row labels (col 1) */}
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

                {/* Data cells */}
                {dayLabels.map((_, rowIndex) =>
                  HOURS.map((hour) => {
                    const cell = cellMap.get(`${rowIndex}-${hour}`);
                    const avg = cell?.avg ?? 0;

                    const showTooltipBelow = rowIndex < 2;
                    const isNearRightEdge = hour >= 21;

                    const unit = avg === 1 ? t("commitUnit") : t("commitsUnit");
                    const tooltipText = t("tooltip", {
                      day: dayFull[rowIndex],
                      hour: formatHour(hour),
                      avg: avg.toFixed(1),
                      unit,
                    });

                    return (
                      <button
                        key={`${rowIndex}-${hour}`}
                        type="button"
                        aria-label={tooltipText}
                        title={tooltipText}
                        onMouseEnter={() =>
                          setTooltip({
                            day: rowIndex,
                            hour,
                            avg,
                            col: hour,
                            row: rowIndex,
                          })
                        }
                        onMouseLeave={handleClearTooltip}
                        className="group relative z-0 w-full rounded-[3px] border transition-transform hover:z-20 hover:scale-110 focus:z-20 focus:outline-none focus:ring-2 focus:ring-[var(--heatmap-focus-ring)]"
                        style={{
                          gridRow: rowIndex + 1,
                          gridColumn: hour + 2, // +2 because col 1 is the day label
                          backgroundColor: getCellColor(avg),
                          borderColor: themeConfig.border,
                          ["--heatmap-focus-ring" as any]: themeConfig.accent,
                        }}
                      >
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
                          {tooltipText}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4 text-xs text-[var(--muted-foreground)]">
            <p>
              {t("commitsAnalysed", { total: totalCommits })}
              {peak && peak.avg > 0 && (
                <span className="ml-2 font-medium text-[var(--foreground)]">
                  {t("peakBanner", {
                    day: dayFull[peak.day],
                    hour: formatHour(peak.hour),
                    avg: peak.avg.toFixed(1),
                  })}
                </span>
              )}
            </p>
            {updatedLabel && <p>{updatedLabel}</p>}
          </div>
        </>
      )}
    </div>
  );
}
