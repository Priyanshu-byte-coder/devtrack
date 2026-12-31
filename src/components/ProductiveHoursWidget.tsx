"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import CustomRange from "@/components/dashboard/CustomRange";
import HeatmapColors from "@/components/dashboard/HeatmapColors";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

const DEFAULT_DAYS = 90;

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const PRESET_RANGES = [
  { key: "30d", days: 30 },
  { key: "90d", days: 90 },
  { key: "6mo", days: 180 },
  { key: "1yr", days: 365 },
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
  const hq = useTranslations("hq");
  const { selectedAccount } = useAccount();
  const locale = useLocale();
  const { themeConfig } = useHeatmapTheme();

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

  const columns = { gridTemplateColumns: "2.6rem repeat(24, 1fr)" };

  return (
    <Widget
      title={t("title")}
      tone="var(--c-green)"
      busy={loading}
      controls={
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
            chipLabel={customLabel ?? t("customButton")}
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
      }
    >
      <p className="mb-6 max-w-[70ch]">{t("chartDescription")}</p>

      {loading ? (
        <div className="dash-wait h-[230px]" />
      ) : error ? (
        <WidgetMessage error>
          <p>
            {error} {t("refreshPrompt")}
          </p>
        </WidgetMessage>
      ) : (
        <>
          <div className="mb-1 grid gap-x-0.5 sm:gap-x-1" style={columns}>
            {HOURS.filter((h) => h % 3 === 0).map((h) => (
              <span
                key={h}
                className={`flex justify-center whitespace-nowrap text-[15px] ${
                  h % 6 ? "max-sm:hidden" : ""
                }`}
                style={{ gridColumn: h + 2, width: 0, marginLeft: "50%" }}
              >
                {formatHour(h)}
              </span>
            ))}
          </div>

          <div
            className="grid gap-0.5 sm:gap-1"
            style={{ ...columns, gridAutoRows: "28px" }}
          >
            {dayLabels.map((label, rowIndex) => (
              <span
                key={label}
                className="self-center text-[15px]"
                style={{ gridRow: rowIndex + 1, gridColumn: 1 }}
              >
                {label}
              </span>
            ))}

            {dayLabels.map((_, rowIndex) =>
              HOURS.map((hour) => {
                const avg = cellMap.get(`${rowIndex}-${hour}`)?.avg ?? 0;
                const tooltipText = t("tooltip", {
                  day: dayFull[rowIndex],
                  hour: formatHour(hour),
                  avg: avg.toFixed(1),
                  unit: avg === 1 ? t("commitUnit") : t("commitsUnit"),
                });

                return (
                  <button
                    key={`${rowIndex}-${hour}`}
                    type="button"
                    aria-label={tooltipText}
                    title={tooltipText}
                    className="group dash-cell"
                    style={{
                      gridRow: rowIndex + 1,
                      gridColumn: hour + 2,
                      backgroundColor: getCellColor(avg),
                    }}
                  >
                    <span
                      className="dash-tip"
                      data-below={rowIndex < 2 || undefined}
                      data-right={hour >= 16 || undefined}
                      data-left={hour < 8 || undefined}
                    >
                      {tooltipText}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p>
              {t("commitsAnalysed", { total: totalCommits })}
              {peak && peak.avg > 0 && (
                <b className="ml-3">
                  {t("peakBanner", {
                    day: dayFull[peak.day],
                    hour: formatHour(peak.hour),
                    avg: peak.avg.toFixed(1),
                  })}
                </b>
              )}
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
        </>
      )}
    </Widget>
  );
}
