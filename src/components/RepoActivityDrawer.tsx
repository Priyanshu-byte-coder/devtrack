"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  formatHourRange,
  summarizeCodingActivity,
} from "@/lib/coding-activity-insights";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { X } from "lucide-react";
import { useAccount } from "@/components/AccountContext";
import Facts from "@/components/dashboard/Facts";
import { WidgetMessage } from "@/components/dashboard/Widget";
import { utcToLocalDate } from "@/lib/date-utils";

const DATA_WINDOW_DAYS = 90;

interface RepoActivityDrawerProps {
  repoName: string;
  isOpen: boolean;
  onClose: () => void;
}

// Same helper as ContributionHeatmap
function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildHeatmap(days: number, contributions: Record<string, number>) {
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);

  const startDate = new Date(endDate);
  startDate.setDate(endDate.getDate() - (days - 1));
  startDate.setHours(0, 0, 0, 0);

  const firstWeekStart = new Date(startDate);
  firstWeekStart.setDate(startDate.getDate() - startDate.getDay());
  firstWeekStart.setHours(0, 0, 0, 0);

  const lastWeekEnd = new Date(endDate);
  lastWeekEnd.setDate(endDate.getDate() + (6 - endDate.getDay()));
  lastWeekEnd.setHours(23, 59, 59, 999);

  const cells: {
    date: Date;
    dateKey: string;
    count: number;
    inRange: boolean;
  }[] = [];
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

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// 1 January 2023 was a Sunday, so day index 0..6 maps to Sunday..Saturday.
function formatWeekday(
  dayIndex: number,
  locale: string,
  weekday: "short" | "long"
) {
  return new Intl.DateTimeFormat(locale, { weekday }).format(
    new Date(2023, 0, 1 + dayIndex)
  );
}

export default function RepoActivityDrawer({
  repoName,
  isOpen,
  onClose,
}: RepoActivityDrawerProps) {
  const t = useTranslations("repositories.activityDrawer");
  const locale = useLocale();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const { themeConfig } = useHeatmapTheme();
  const { selectedAccount } = useAccount();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen || !repoName) return;

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, repoName, onClose]);

  useEffect(() => {
    if (!isOpen || !repoName) return;

    let active = true;
    setLoading(true);
    setData(null);

    const accountParam = selectedAccount
      ? `?accountId=${encodeURIComponent(selectedAccount)}`
      : "";

    fetch(`/api/metrics/repos/${repoName}/commits${accountParam}`)
      .then((r) => {
        if (!r.ok) throw new Error("Failed to fetch repo commits");
        return r.json();
      })
      .then((d) => {
        if (!active) return;
        if (d.error) {
          setData(null);
        } else {
          const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
          const timestamps: string[] = d.timestamps;
          const summary = summarizeCodingActivity(timestamps, userTimeZone);
          // The grid uses browser-local days. The API's day keys can differ
          // from those local dates for commits near midnight.
          const heatmapData: Record<string, number> = {};
          for (const timestamp of timestamps) {
            const date = new Date(timestamp);
            if (!Number.isFinite(date.getTime())) continue;
            const dateKey = utcToLocalDate(date, userTimeZone);
            heatmapData[dateKey] = (heatmapData[dateKey] ?? 0) + 1;
          }
          setData({ heatmapData, summary });
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setData(null);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, repoName, selectedAccount]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const opener = document.activeElement;
    const closeButton = closeButtonRef.current;
    if (!closeButton) return;

    closeButton.focus();

    function keepFocusInDrawer(event: KeyboardEvent) {
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey)
        return;

      // Close is currently the drawer's only tabbable control.
      event.preventDefault();
      closeButtonRef.current?.focus();
    }

    window.addEventListener("keydown", keepFocusInDrawer);
    return () => {
      window.removeEventListener("keydown", keepFocusInDrawer);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  const cells = useMemo(() => {
    if (!data?.heatmapData) return [];
    return buildHeatmap(90, data.heatmapData);
  }, [data]);

  const dayLabels = useMemo(
    () => DAY_NAMES.map((_, index) => formatWeekday(index, locale, "short")),
    [locale]
  );

  if (!isOpen) return null;

  const mostActiveDayIndex = data?.summary.mostActiveDay
    ? DAY_NAMES.indexOf(data.summary.mostActiveDay.day)
    : -1;
  const mostActiveDay =
    mostActiveDayIndex >= 0
      ? formatWeekday(mostActiveDayIndex, locale, "long")
      : data?.summary.mostActiveDay?.day;
  const peakHour =
    typeof data?.summary.mostActiveHour?.hour === "number"
      ? formatHourRange(data.summary.mostActiveHour.hour, locale)
      : data?.summary.mostActiveHour?.label;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/75"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="dash-sheet"
        style={{ ["--tone" as string]: "var(--c-cyan)" }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
      >
        <div className="mb-7 flex items-start justify-between gap-4">
          <h2 id="drawer-title" className="nd-h3 min-w-0 break-words">
            {repoName}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="dash-close"
            aria-label={t("closeAria")}
          >
            <X aria-hidden="true" />
          </button>
        </div>

        {loading ? (
          <div aria-hidden="true" className="dash-wait h-72" />
        ) : data ? (
          <>
            <Facts
              facts={[
                {
                  label: t("totalCommits", { days: DATA_WINDOW_DAYS }),
                  value: data.summary.totalActivities,
                  color: "var(--c-cyan)",
                },
                {
                  label: t("mostActiveDay"),
                  value: mostActiveDay || t("notAvailable"),
                },
                {
                  label: t("peakHour"),
                  value: peakHour || t("notAvailable"),
                  color: "var(--c-gold)",
                },
              ]}
            />
            <h3 className="nd-title mb-4 mt-9">
              {t("heatmapTitle", { days: DATA_WINDOW_DAYS })}
            </h3>
            <div
              className="repo-heat"
              style={{
                gridTemplateColumns: `auto repeat(${Math.ceil(cells.length / 7)}, minmax(0, 1fr))`,
              }}
            >
              {dayLabels.map((label, rowIndex) => (
                <span
                  key={label}
                  style={{ gridRow: rowIndex + 1, gridColumn: 1 }}
                >
                  {rowIndex % 2 === 0 ? label : ""}
                </span>
              ))}

              {cells.map((cell, index) => {
                const weekIndex = Math.floor(index / 7);
                const dayIndex = index % 7;
                const isFuture = cell.date > new Date();

                return (
                  <div
                    key={cell.dateKey}
                    title={
                      isFuture
                        ? ""
                        : t("cellTitle", {
                            date: cell.dateKey,
                            count: cell.count,
                          })
                    }
                    className={cell.inRange ? undefined : "opacity-35"}
                    style={{
                      gridRow: dayIndex + 1,
                      gridColumn: weekIndex + 2,
                      backgroundColor: isFuture
                        ? "transparent"
                        : cell.count === 0
                          ? "var(--control-hover)"
                          : cell.count < 2
                            ? themeConfig.levelOne
                            : cell.count < 4
                              ? themeConfig.levelTwo
                              : cell.count < 6
                                ? themeConfig.levelThree
                                : themeConfig.levelFour,
                    }}
                  />
                );
              })}
            </div>
          </>
        ) : (
          <WidgetMessage error>{t("failedToLoad")}</WidgetMessage>
        )}
      </div>
    </>
  );
}
