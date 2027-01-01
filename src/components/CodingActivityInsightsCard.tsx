"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BlockBar,
  CHART_AXIS,
  CHART_GRID,
  CHART_TOOLTIP,
} from "@/components/dashboard/chart";
import Facts, { type Fact } from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { useAccount } from "@/components/AccountContext";
import {
  formatHourRange,
  type CodingActivityInsight,
} from "@/lib/coding-activity-insights";

const DATA_WINDOW_DAYS = 90;

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export default function CodingActivityInsightsCard() {
  const t = useTranslations("activity.codingActivityInsights");
  const locale = useLocale();

  const { selectedAccount } = useAccount();
  const [timezone, setTimezone] = useState<string | null>(null);
  const [data, setData] = useState<CodingActivityInsight | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? null);
  }, []);

  const fetchInsights = useCallback(
    (forceRefresh = false) => {
      if (!timezone) {
        return;
      }

      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      params.set("timeZone", timezone);
      if (selectedAccount !== null) {
        params.set("accountId", selectedAccount);
      }
      if (forceRefresh) {
        params.set("refresh", "true");
      }

      fetch(`/api/metrics/coding-activity-insights?${params.toString()}`)
        .then((response) => {
          if (!response.ok) {
            throw new Error("API error");
          }
          return response.json();
        })
        .then((payload: CodingActivityInsight) => {
          if (requestId !== requestIdRef.current) {
            return;
          }

          // A partial payload (e.g. during a GitHub outage) renders the empty state.
          setData(
            payload &&
              Array.isArray(payload.hourlyCounts) &&
              payload.mostActiveHour &&
              payload.leastActiveHour
              ? payload
              : null
          );
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }

          setError(t("error"));
        })
        .finally(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }

          setLoading(false);
        });
    },
    [selectedAccount, timezone, t]
  );

  useEffect(() => {
    if (!timezone) {
      return;
    }

    fetchInsights();
  }, [fetchInsights, timezone]);

  const hourTick = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { hour: "numeric" });
    return (hour: number) => format.format(new Date(2026, 0, 1, hour));
  }, [locale]);

  const chartData = useMemo(() => {
    const counts = data?.hourlyCounts;
    return Array.isArray(counts)
      ? counts.map(({ hour, count }) => ({ hour, count }))
      : [];
  }, [data]);

  const hasData = Boolean(
    data &&
    data.totalActivities > 0 &&
    chartData.some((entry) => entry.count > 0)
  );

  const insightRows = useMemo(() => {
    if (!data) {
      return [];
    }

    const mostActiveLabel =
      typeof data.mostActiveHour.hour === "number"
        ? formatHourRange(data.mostActiveHour.hour, locale)
        : data.mostActiveHour.label;
    const leastActiveLabel =
      typeof data.leastActiveHour.hour === "number"
        ? formatHourRange(data.leastActiveHour.hour, locale)
        : data.leastActiveHour.label;

    const formatCommits = (count: number) =>
      count === 1 ? t("commitCount", { count }) : t("commitsCount", { count });

    const productivityLevel =
      data.productivityLevel === "Excellent"
        ? t("productivityLevels.Excellent")
        : data.productivityLevel === "Very Good"
          ? t("productivityLevels.Very Good")
          : data.productivityLevel === "Good"
            ? t("productivityLevels.Good")
            : data.productivityLevel === "Moderate"
              ? t("productivityLevels.Moderate")
              : t("productivityLevels.Low");

    const rows: Fact[] = [
      {
        label: t("mostActive"),
        value: t("withCommits", {
          time: mostActiveLabel,
          commits: formatCommits(data.mostActiveHour.count),
        }),
      },
      {
        label: t("leastActive"),
        value: t("withCommits", {
          time: leastActiveLabel,
          commits: formatCommits(data.leastActiveHour.count),
        }),
      },
      {
        label: t("consistency"),
        value: t("weeklyConsistency", {
          score: data.consistencyScore ?? 0,
        }),
      },

      {
        label: t("productivity"),
        value: productivityLevel,
        // Without the coloured dot that starts each level.
        valueLabel: t("productivityLevel", {
          level: productivityLevel.replace(/^[^\p{L}]+/u, ""),
        }),
      },

      {
        label: t("dailyAverage"),
        value: t("commitsPerDay", {
          count: data.averageDailyCommits ?? 0,
        }),
      },
    ];

    if (data.mostActiveDay) {
      const dayIndex = DAY_NAMES.indexOf(data.mostActiveDay.day);
      const localizedDay =
        dayIndex >= 0
          ? new Intl.DateTimeFormat(locale, { weekday: "long" }).format(
              new Date(2023, 0, 1 + dayIndex)
            )
          : data.mostActiveDay.day;

      rows.push({
        label: t("bestDay"),
        value: t("withCommits", {
          time: localizedDay,
          commits: formatCommits(data.mostActiveDay.count),
        }),
      });
    }

    return rows;
  }, [data, locale, t]);

  const trend = data?.weeklyTrend;
  const subtitle = [
    t("lastDays", { days: DATA_WINDOW_DAYS }),
    t("commitsByHour"),
    data?.timezone ?? timezone ?? t("localTimezone"),
  ].join(" · ");

  return (
    <Widget
      title={t("title")}
      tone="var(--c-purple)"
      controls={
        <button
          type="button"
          onClick={() => fetchInsights(true)}
          disabled={loading}
          aria-label={t("refreshAria")}
          className="nd-line nd-chip ![--line:var(--c-purple)]"
        >
          <RefreshCw
            aria-hidden="true"
            className={`h-5 w-5 ${loading ? "motion-safe:animate-spin" : ""}`}
          />
          {loading ? t("refreshing") : t("refresh")}
        </button>
      }
    >
      <p className="mb-6 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        {trend && (
          <b
            className={`text-xl ${
              trend.direction === "up"
                ? "!text-[var(--success)]"
                : trend.direction === "down"
                  ? "!text-[var(--destructive)]"
                  : ""
            }`}
          >
            {trend.direction === "up"
              ? t("trends.improving", { percent: trend.percentage })
              : trend.direction === "down"
                ? t("trends.declining", { percent: trend.percentage })
                : t("trends.stable")}
          </b>
        )}
        <span>{subtitle}</span>
      </p>

      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("loadingAria")}</span>
          <div className="dash-wait h-[300px]" />
        </div>
      ) : error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={() => fetchInsights()}
              className="nd-btn nd-btn-alt"
            >
              {t("tryAgain")}
            </button>
          }
        >
          <p>{error}</p>
        </WidgetMessage>
      ) : !hasData ? (
        <WidgetMessage>
          <p>{t("emptyState")}</p>
        </WidgetMessage>
      ) : (
        <>
          <div className="mb-10 h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barCategoryGap="14%">
                <CartesianGrid {...CHART_GRID} />
                <XAxis
                  {...CHART_AXIS}
                  dataKey="hour"
                  interval="equidistantPreserveStart"
                  minTickGap={16}
                  tickFormatter={hourTick}
                />
                <YAxis {...CHART_AXIS} allowDecimals={false} width={36} />
                <Tooltip
                  {...CHART_TOOLTIP}
                  separator=""
                  labelFormatter={(hour) =>
                    formatHourRange(Number(hour), locale)
                  }
                  formatter={(value: any) => [
                    Number(value) === 1
                      ? t("commitCount", { count: Number(value) })
                      : t("commitsCount", { count: Number(value) }),
                    "",
                  ]}
                />
                <Bar
                  dataKey="count"
                  fill="var(--c-purple)"
                  shape={<BlockBar />}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <Facts facts={insightRows} />

          <div className="dash-split mt-10">
            {!!data?.summary?.length && (
              <div>
                <h3 className="nd-h3 mb-4">{t("productivitySummary")}</h3>
                {data.summary.map((item) => (
                  <p key={item} className="mb-2 text-lg">
                    {item}
                  </p>
                ))}
              </div>
            )}
            {!!data?.recommendations?.length && (
              <div>
                <h3 className="nd-h3 mb-4">{t("recommendations")}</h3>
                {data.recommendations.map((item) => (
                  <p key={item} className="mb-2 text-lg">
                    • {item}
                  </p>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </Widget>
  );
}
