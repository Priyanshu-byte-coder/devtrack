"use client";
import { formatFreezeDate, useStreakTracker } from "@/hooks/useStreakTracker";
import { useEffect } from "react";
import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import ConfirmModal from "@/components/ConfirmModal";
import { showOnScreen } from "@/components/dashboard/cabinet/screen";
import { useDashboardWidgetA11y } from "@/components/dashboard/DashboardWidgetA11yContext";
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import StreakMilestoneBanner from "@/components/StreakMilestoneBanner";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";

const DATA_WINDOW_DAYS = 90;
const TONE = "var(--c-orange)";

interface ContributionData {
  days: number;
  total: number;
  data: Record<string, number>;
}

export { useStreakTracker } from "@/hooks/useStreakTracker";

export default function StreakTracker() {
  const t = useTranslations("dashboard");
  const hq = useTranslations("hq");
  const locale = useLocale();

  const {
    selectedAccount,
    data,
    setData,
    contributionData,
    setContributionData,
    freezeDates,
    setFreezeDates,
    loading,
    dismissedMilestones,
    lastCelebratedMilestone,
    lastUpdated,
    minutesAgo,
    copied,
    error,
    setError,
    calendarMonth,
    setCalendarMonth,
    freeze,
    setFreeze,
    freezeLoading,
    setFreezeLoading,
    cancelling,
    confirmCancel,
    showFreezeConfirm,
    setShowFreezeConfirm,
    setConfirmCancel,
    isDownloading,
    containerRef,
    animatedCurrent,
    animatedLongest,
    animatedActiveDays,
    handleDownload,
    fetchStreak,
    handleApplyFreeze,
    handleCancelFreeze,
    currentMilestone,
    shouldShowBanner,
    handleDismissBanner,
    handleCopy,
  } = useStreakTracker({
    t: (key, values) => t(key as never, values as never),
    say: (key, values) => hq(`streak.${key}`, values),
    locale,
  });

  // A freeze was used recently: the button stays disabled until this date.
  const freezeNextAvailable = freeze?.nextAvailable ?? null;
  const freezeNextAvailableLabel = freezeNextAvailable
    ? formatFreezeDate(freezeNextAvailable, locale)
    : null;

  const { setSummary, setIsUpdating } =
    useDashboardWidgetA11y("streak-tracker");

  useEffect(() => {
    setIsUpdating(loading);
  }, [loading, setIsUpdating]);

  useEffect(() => {
    if (!data) {
      setSummary(null);
      return;
    }
    const currentFormatted = new Intl.NumberFormat(locale).format(data.current);
    showOnScreen({ streak: data.current });
    const longestFormatted = new Intl.NumberFormat(locale).format(data.longest);
    setSummary(
      hq("streak.summary", {
        current: currentFormatted,
        longest: longestFormatted,
      })
    );
  }, [data, hq, locale, setSummary]);

  if (loading) {
    return (
      <Widget title={t("streakTracker.title")} tone={TONE}>
        {data?.complete === false && (
          <p role="status" className="mb-4">
            {t("streakTracker.partialHistoryNotice", {
              reason: serverMessage(
                locale,
                data.partialReason,
                t("streakTracker.partialHistoryDefaultReason")
              ),
            })}
          </p>
        )}
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("streakTracker.loadingStreak")}</span>
          <div className="dash-wait h-[520px]" />
        </div>
      </Widget>
    );
  }

  if (error) {
    return (
      <Widget title={t("streakTracker.title")} tone={TONE}>
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={() => fetchStreak()}
              className="nd-btn nd-btn-alt"
            >
              {t("streakTracker.tryAgain")}
            </button>
          }
        >
          <p>{error}</p>
        </WidgetMessage>
      </Widget>
    );
  }
  if (
    !contributionData ||
    !contributionData.data ||
    Object.keys(contributionData.data).length === 0
  ) {
    return (
      <Widget title={t("streakTracker.noContributionDataTitle")} tone={TONE}>
        <WidgetMessage
          action={
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn"
            >
              {t("streakTracker.openGithub")}
            </a>
          }
        >
          <p>{t("streakTracker.noContributionDataDesc")}</p>
        </WidgetMessage>
      </Widget>
    );
  }
  const MILESTONES = [
    { days: 30, label: t("streakTracker.milestone30") },
    { days: 14, label: t("streakTracker.milestone14") },
    { days: 7, label: t("streakTracker.milestone7") },
    { days: 3, label: t("streakTracker.milestone3") },
  ];

  const badge = MILESTONES.find((m) => (data?.current ?? 0) >= m.days);
  const nextMilestone = [...MILESTONES]
    .reverse()
    .find((m) => (data?.current ?? 0) < m.days);
  const activeDayData = calculateActiveDayInsights(
    contributionData?.data,
    locale
  );
  const monthlyTrend = calculateMonthlyTrend(contributionData, locale, t);

  const formattedDataWindowDays = new Intl.NumberFormat(locale).format(
    DATA_WINDOW_DAYS
  );
  const dataWindowLabel = t("streakTracker.dataWindowLabel", {
    days: formattedDataWindowDays,
  });

  const remainingDaysToNext = nextMilestone
    ? nextMilestone.days - (data?.current ?? 0)
    : 0;
  const remainingDaysFormatted = new Intl.NumberFormat(locale).format(
    remainingDaysToNext
  );
  const targetDaysFormatted = nextMilestone
    ? new Intl.NumberFormat(locale).format(nextMilestone.days)
    : "";

  const number = new Intl.NumberFormat(locale);
  const facts = data
    ? [
        {
          label: t("streakTracker.currentStreak"),
          value: `${number.format(animatedCurrent)} ${t("streakTracker.daysUnit")}`,
          color: data.current > 0 ? TONE : undefined,
        },
        {
          label: t("streakTracker.longestStreak"),
          value: `${number.format(animatedLongest)} ${t("streakTracker.daysUnit")}`,
          color: "var(--c-gold)",
        },
        {
          label: t("streakTracker.activeDaysWindow", {
            days: formattedDataWindowDays,
          }),
          value: `${number.format(animatedActiveDays)} ${t("streakTracker.daysUnit")}`,
          note: t("streakTracker.activeDaysTooltip", {
            window: dataWindowLabel.toLowerCase(),
          }),
          color: "var(--c-green)",
        },
        {
          label: t("streakTracker.lastCommit"),
          value: data.lastCommitDate
            ? new Intl.DateTimeFormat(locale, {
                month: "short",
                day: "numeric",
              }).format(new Date(data.lastCommitDate))
            : "—",
          note: t("streakTracker.lastCommitTooltip"),
          color: "var(--c-cyan)",
        },
      ]
    : [];
  const average = (commits: number) =>
    t("streakTracker.avgCommitsPerDay", {
      count: new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(commits),
    });

  return (
    <>
      {shouldShowBanner && currentMilestone && (
        <StreakMilestoneBanner
          streak={currentMilestone}
          onDismiss={handleDismissBanner}
        />
      )}
      <div ref={containerRef} data-testid="streak-widget">
        <Widget
          title={t("streakTracker.title")}
          tone={TONE}
          controls={
            data && (
              <div className="nd-row" data-skip-capture="">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="nd-line nd-chip"
                  aria-label={t("streakTracker.copyStatsAriaLabel")}
                >
                  <CopyFeedback
                    copied={copied}
                    iconClassName="h-5 w-5"
                    copiedLabel={hq("copied")}
                    copiedClassName=""
                  />
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="nd-line nd-chip"
                  aria-label={t("streakTracker.downloadStatsAriaLabel")}
                >
                  <Download className="h-5 w-5" aria-hidden="true" />
                  {t("streakTracker.saveImageButton")}
                </button>
              </div>
            )
          }
        >
          <div className="dash-split">
            <div>
              <Facts facts={facts} />

              {badge && (
                <p className="mt-9 bg-[var(--c-gold)] px-5 py-3 text-lg font-semibold text-[#05070f]">
                  {t("streakTracker.milestoneBadgeReached", {
                    label: badge.label,
                  })}
                  {nextMilestone &&
                    t("streakTracker.milestoneRemaining", {
                      count: remainingDaysFormatted,
                      unit:
                        remainingDaysToNext === 1
                          ? t("streakTracker.dayUnit")
                          : t("streakTracker.daysUnit"),
                      target: targetDaysFormatted,
                    })}
                </p>
              )}
              {monthlyTrend.isValid && (
                <p className="mt-5 flex flex-wrap gap-x-3 text-lg">
                  <span>
                    {t("streakTracker.thisMonthActiveDays", {
                      count: number.format(monthlyTrend.thisMonth),
                    })}
                  </span>
                  <span className={monthlyTrend.colorClass}>
                    {monthlyTrend.text}
                  </span>
                </p>
              )}

              {activeDayData.isValid && activeDayData.peakDay && (
                <div className="mt-9">
                  <p className="mb-4 text-lg">
                    {t("streakTracker.mostActiveDay")}:{" "}
                    <b>{activeDayData.peakDay.label}</b> (
                    {average(activeDayData.peakDay.avgCommits)})
                  </p>
                  <ul className="dash-bars">
                    {activeDayData.insights.map((item) => (
                      <li
                        key={item.label}
                        title={`${item.label}: ${average(item.avgCommits)}`}
                        data-top={
                          item.label === activeDayData.peakDay?.label ||
                          undefined
                        }
                      >
                        <i
                          style={{
                            height: `${Math.max(12, (item.avgCommits / (activeDayData.peakDay?.avgCommits || 1)) * 100)}%`,
                          }}
                        />
                        {item.shortLabel}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {freeze && (
                <div className="mt-9">
                  <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <span className="nd-h3">
                      {freeze.hasFreeze
                        ? t("streakTracker.freezeActiveToday")
                        : t("streakTracker.streakFreezeTitle")}
                    </span>
                    {!freeze.hasFreeze && (
                      <span>
                        {t("streakTracker.freezesAvailable", {
                          count: freezeNextAvailable ? 0 : 1,
                        })}
                      </span>
                    )}
                  </p>
                  <p className="mb-4 mt-2">
                    {t("streakTracker.streakFreezeHelpTooltip")}
                  </p>
                  <div className="nd-row">
                    {!freeze.hasFreeze ? (
                      <>
                        <button
                          type="button"
                          data-testid="streak-freeze-button"
                          onClick={() => setShowFreezeConfirm(true)}
                          disabled={freezeLoading || !!freezeNextAvailable}
                          aria-describedby={
                            freezeNextAvailable
                              ? "streak-freeze-cooldown"
                              : undefined
                          }
                          className="nd-btn"
                        >
                          {freezeLoading
                            ? t("streakTracker.freezing")
                            : t("streakTracker.freezeStreakButton")}
                        </button>
                        {freezeNextAvailableLabel && (
                          <span
                            id="streak-freeze-cooldown"
                            data-testid="streak-freeze-cooldown"
                          >
                            {t("streakTracker.freezeCooldownNote", {
                              date: freezeNextAvailableLabel,
                            })}
                          </span>
                        )}
                      </>
                    ) : confirmCancel ? (
                      <>
                        <span>{t("streakTracker.removeFreezeQuestion")}</span>
                        <button
                          type="button"
                          onClick={handleCancelFreeze}
                          disabled={cancelling || freezeLoading}
                          className="nd-btn"
                          data-danger=""
                        >
                          {cancelling
                            ? t("streakTracker.removingFreeze")
                            : t("streakTracker.yesRemove")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(false)}
                          disabled={cancelling || freezeLoading}
                          className="nd-btn nd-btn-alt"
                        >
                          {t("streakTracker.keepFreeze")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelFreeze}
                        disabled={cancelling || freezeLoading}
                        className="nd-btn nd-btn-alt"
                      >
                        {t("streakTracker.cancelFreeze")}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <StreakCalendar
              contributions={contributionData.data}
              freezeDates={
                freeze?.freezeDate
                  ? Array.from(new Set([...freezeDates, freeze.freezeDate]))
                  : freezeDates
              }
              currentMonth={calendarMonth}
              onMonthChange={setCalendarMonth}
              locale={locale}
              t={t}
            />
          </div>
          {lastUpdated && (
            <p className="mt-6">
              {minutesAgo === 0
                ? t("streakTracker.updatedJustNow")
                : t("streakTracker.updatedMinAgo", {
                    minutes: number.format(minutesAgo),
                  })}
            </p>
          )}
        </Widget>
      </div>
      <ConfirmModal
        isOpen={showFreezeConfirm}
        title={t("streakTracker.freezeModalTitle")}
        message={t("streakTracker.freezeModalMessage")}
        confirmLabel={t("streakTracker.freezeModalConfirm")}
        cancelLabel={t("streakTracker.freezeModalCancel")}
        onConfirm={() => {
          setShowFreezeConfirm(false);
          handleApplyFreeze();
        }}
        onCancel={() => setShowFreezeConfirm(false)}
        disabled={freezeLoading}
      />
    </>
  );
}

interface StreakCalendarProps {
  contributions: Record<string, number>;
  freezeDates: string[];
  currentMonth: Date;
  onMonthChange: (date: Date) => void;
  locale?: string;
  t?: (key: string, values?: Record<string, string | number>) => string;
}

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function StreakCalendar({
  contributions,
  freezeDates,
  currentMonth,
  onMonthChange,
  locale = "en-US",
  t,
}: StreakCalendarProps) {
  const today = new Date();
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startingDayOfWeek = firstDay.getDay();

  const { getCalendarStyle, themeConfig } = useHeatmapTheme();
  const monthName = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
  }).format(firstDay);

  const dayLabels = Array.from({ length: 7 }, (_, i) => {
    // 2026-01-04 was a Sunday
    const d = new Date(2026, 0, 4 + i);
    return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d);
  });

  const calendarDays: Array<{ date: Date | null; dayOfMonth: number | null }> =
    [];

  for (let i = 0; i < startingDayOfWeek; i++) {
    calendarDays.push({ date: null, dayOfMonth: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push({ date: new Date(year, month, day), dayOfMonth: day });
  }
  const totalCells = Math.ceil(calendarDays.length / 7) * 7;
  while (calendarDays.length < totalCells) {
    calendarDays.push({ date: null, dayOfMonth: null });
  }

  const handlePrevMonth = () => onMonthChange(new Date(year, month - 1));
  const handleNextMonth = () => onMonthChange(new Date(year, month + 1));
  const freezeSet = new Set(freezeDates);

  const statusNames = {
    frozen: t ? t("streakTracker.statusFrozen") : "Frozen",
    committed: t ? t("streakTracker.statusCommitted") : "Committed",
    missed: t ? t("streakTracker.statusMissed") : "Missed",
  };

  const prevMonthText = t ? t("streakTracker.prevMonth") : "← Prev";
  const nextMonthText = t ? t("streakTracker.nextMonth") : "Next →";
  const prevMonthAriaLabel = t
    ? t("streakTracker.prevMonthAriaLabel")
    : "Previous month";
  const nextMonthAriaLabel = t
    ? t("streakTracker.nextMonthAriaLabel")
    : "Next month";

  return (
    <div className="min-w-0">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="nd-h3">{monthName}</h3>
        <div className="dash-choice" data-skip-capture="">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="nd-line nd-chip"
            aria-label={prevMonthAriaLabel}
          >
            {prevMonthText}
          </button>
          <button
            type="button"
            onClick={handleNextMonth}
            className="nd-line nd-chip"
            aria-label={nextMonthAriaLabel}
          >
            {nextMonthText}
          </button>
        </div>
      </div>

      <div className="dash-month">
        {dayLabels.map((label) => (
          <span key={label}>{label}</span>
        ))}
        {calendarDays.map(({ date, dayOfMonth }, idx) => {
          if (!date) return <span key={`empty-${idx}`} />;

          const dateStr = toLocalDateStr(date);
          const commitCount = contributions[dateStr] ?? 0;
          const isFuture = date > today;
          const isFrozen = freezeSet.has(dateStr) && commitCount === 0;
          const status = isFrozen
            ? "frozen"
            : commitCount > 0
              ? "committed"
              : "missed";
          const day = new Intl.DateTimeFormat(locale, {
            weekday: "short",
            month: "short",
            day: "numeric",
          }).format(date);
          const tooltip = `${day}: ${statusNames[status]}${
            commitCount > 0
              ? ` (${new Intl.NumberFormat(locale).format(commitCount)})`
              : ""
          }`;

          return (
            <div
              key={dateStr}
              className="group"
              data-day={isFuture ? "future" : status}
              data-dim={commitCount < 3 || undefined}
              data-today={
                date.toDateString() === today.toDateString() || undefined
              }
              style={
                !isFuture && commitCount > 0
                  ? {
                      backgroundColor:
                        getCalendarStyle(commitCount).backgroundColor,
                    }
                  : undefined
              }
              title={isFuture ? undefined : tooltip}
            >
              {new Intl.NumberFormat(locale).format(dayOfMonth ?? 0)}
              {!isFuture && <span className="dash-tip">{tooltip}</span>}
            </div>
          );
        })}
      </div>

      <ul className="dash-month-key">
        <li>
          <i data-day="committed" style={{ background: themeConfig.accent }} />
          {t ? t("streakTracker.legendCommitted") : "Committed"}
        </li>
        <li>
          <i data-day="frozen" />
          {t ? t("streakTracker.legendFrozen") : "Frozen"}
        </li>
        <li>
          <i data-day="missed" />
          {t ? t("streakTracker.legendMissed") : "Missed"}
        </li>
        <li>
          <i data-day="future" />
          {t ? t("streakTracker.legendFuture") : "Future"}
        </li>
      </ul>
    </div>
  );
}

interface WeekdayInsight {
  label: string;
  shortLabel: string;
  totalCommits: number;
  countDays: number;
  avgCommits: number;
}

export function calculateActiveDayInsights(
  data: Record<string, number> | undefined | null,
  locale = "en-US"
): {
  insights: WeekdayInsight[];
  peakDay: WeekdayInsight | null;
  isValid: boolean;
} {
  if (!data || Object.keys(data).length < 14) {
    return { insights: [], peakDay: null, isValid: false };
  }

  const dayNames = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2026, 0, 4 + i); // Sunday
    return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(d);
  });
  const shortNames = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2026, 0, 4 + i);
    return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d);
  });

  const totals = [0, 0, 0, 0, 0, 0, 0];
  const counts = [0, 0, 0, 0, 0, 0, 0];

  for (const [dateStr, commitCount] of Object.entries(data)) {
    const parts = dateStr.split("-").map(Number);
    if (
      parts.length === 3 &&
      !isNaN(parts[0]) &&
      !isNaN(parts[1]) &&
      !isNaN(parts[2])
    ) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      if (!isNaN(d.getTime())) {
        const dayIdx = d.getDay();
        totals[dayIdx] += commitCount;
        counts[dayIdx] += 1;
      }
    }
  }

  const insights: WeekdayInsight[] = [];
  for (let i = 0; i < 7; i++) {
    const totalCommits = totals[i];
    const countDays = counts[i];
    const avgCommits = countDays > 0 ? totalCommits / countDays : 0;
    insights.push({
      label: dayNames[i],
      shortLabel: shortNames[i],
      totalCommits,
      countDays,
      avgCommits,
    });
  }

  let maxAvg = -1;
  for (const item of insights) {
    if (item.avgCommits > maxAvg) {
      maxAvg = item.avgCommits;
    }
  }

  const tiedDays = insights.filter((item) => item.avgCommits === maxAvg);
  tiedDays.sort((a, b) => a.label.localeCompare(b.label));
  const peakDay = tiedDays.length > 0 ? tiedDays[0] : null;

  return { insights, peakDay, isValid: true };
}

interface MonthlyTrendResult {
  isValid: boolean;
  thisMonth: number;
  lastMonth: number;
  text: string;
  colorClass: string;
}

export function calculateMonthlyTrend(
  contrib: ContributionData | undefined | null,
  locale = "en-US",
  t?: (key: string, values?: Record<string, string | number>) => string
): MonthlyTrendResult {
  if (!contrib || !contrib.data) {
    return {
      isValid: false,
      thisMonth: 0,
      lastMonth: 0,
      text: "",
      colorClass: "",
    };
  }

  if (contrib.days < 30) {
    return {
      isValid: false,
      thisMonth: 0,
      lastMonth: 0,
      text: "",
      colorClass: "",
    };
  }

  const data = contrib.data;

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  const prevDate = new Date(currentYear, currentMonth - 1, 1);
  const prevYear = prevDate.getFullYear();
  const prevMonth = prevDate.getMonth();

  let thisMonth = 0;
  let lastMonth = 0;

  for (const [dateStr, count] of Object.entries(data)) {
    if (count > 0) {
      const parts = dateStr.split("-").map(Number);
      if (
        parts.length === 3 &&
        !isNaN(parts[0]) &&
        !isNaN(parts[1]) &&
        !isNaN(parts[2])
      ) {
        const d = new Date(parts[0], parts[1] - 1, parts[2]);
        if (!isNaN(d.getTime())) {
          if (
            d.getFullYear() === currentYear &&
            d.getMonth() === currentMonth
          ) {
            thisMonth++;
          } else if (
            d.getFullYear() === prevYear &&
            d.getMonth() === prevMonth
          ) {
            lastMonth++;
          }
        }
      }
    }
  }

  let text = "";
  let colorClass = "";

  // This month is only partly over, so compare active-day rates rather than
  // raw counts: days elapsed this month vs the whole of last month. Raw
  // counts show a steep false decline early in every month (active every
  // day in both months still read as down ~68% on the 10th).
  const daysElapsedThisMonth = now.getDate();
  const daysInLastMonth = new Date(prevYear, prevMonth + 1, 0).getDate();

  if (lastMonth === 0) {
    text = t ? t("streakTracker.firstMonthTracked") : "First month tracked!";
    colorClass = "text-[var(--accent-ink)] font-medium";
  } else {
    const thisRate = thisMonth / daysElapsedThisMonth;
    const lastRate = lastMonth / daysInLastMonth;
    const deltaCalc = ((thisRate - lastRate) / lastRate) * 100;
    const formatted = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
    }).format(Math.abs(deltaCalc));

    if (deltaCalc > 0) {
      text = t
        ? t("streakTracker.trendUpVsLastMonth", { percent: formatted })
        : `↑${formatted}% vs last month`;
      colorClass = "text-[var(--success)] font-medium";
    } else if (deltaCalc < 0) {
      text = t
        ? t("streakTracker.trendDownVsLastMonth", { percent: formatted })
        : `↓${formatted}% vs last month`;
      colorClass = "text-[var(--destructive)] font-medium";
    } else {
      text = t ? t("streakTracker.trendSameVsLastMonth") : `=0% vs last month`;
      colorClass = "text-[var(--muted-foreground)] font-medium";
    }
  }

  return { isValid: true, thisMonth, lastMonth, text, colorClass };
}
