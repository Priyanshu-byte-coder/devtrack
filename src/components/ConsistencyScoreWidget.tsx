"use client";

import { registerDashboardRefresh } from "@/lib/dashboard-sync";
import { useCallback, useEffect, useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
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
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { InfoTip } from "@/components/ui/info-tip";
import { useAccount } from "@/components/AccountContext";
import {
  isRecentlyActiveFromScore,
  type ConsistencyScoreResult,
} from "@/lib/consistency-score";

const GRADE_COLORS: Record<ConsistencyScoreResult["grade"], string> = {
  S: "var(--c-green)",
  A: "var(--c-cyan)",
  B: "var(--c-gold)",
  C: "var(--c-orange)",
  D: "var(--c-red)",
};

/** Formats a `yyyy-MM` month key as a short month in the UI language. */
function formatMonth(monthKey: string, locale: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month) return monthKey;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export default function ConsistencyScoreWidget() {
  const t = useTranslations("activity.consistencyScore");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [data, setData] = useState<ConsistencyScoreResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchScoreRequest = useRef(0);
  const fetchScore = useCallback(
    async (sync = false) => {
      const request = ++fetchScoreRequest.current;
      setLoading(true);
      setError(null);

      try {
        const url =
          selectedAccount !== null
            ? `/api/metrics/consistency-score?accountId=${encodeURIComponent(selectedAccount)}`
            : "/api/metrics/consistency-score";
        const res = await fetch(url);

        if (!res.ok) {
          throw new Error("Failed to fetch consistency score");
        }

        const json = (await res.json()) as ConsistencyScoreResult;
        if (request !== fetchScoreRequest.current) return;
        setData(json);
      } catch (err) {
        if (request === fetchScoreRequest.current) {
          console.error("Failed to fetch consistency score:", err);
          setError(t("errorMessage"));
        }
        if (sync) throw err;
      } finally {
        if (request === fetchScoreRequest.current) {
          setLoading(false);
        }
      }
    },
    [selectedAccount, t]
  );

  useEffect(
    () => registerDashboardRefresh(() => fetchScore(true)),
    [fetchScore]
  );

  useEffect(() => {
    fetchScore();
  }, [fetchScore]);

  if (loading || error || !data) {
    return (
      <Widget title={t("title")} tone="var(--c-gold)">
        {loading ? (
          <div
            role="status"
            aria-busy="true"
            aria-label={t("loadingAria")}
            className="dash-wait h-[300px]"
          />
        ) : error ? (
          <WidgetMessage
            error
            action={
              <button
                type="button"
                onClick={() => fetchScore()}
                className="nd-btn nd-btn-alt"
              >
                {t("tryAgain")}
              </button>
            }
          >
            <p>{error}</p>
          </WidgetMessage>
        ) : (
          <WidgetMessage>
            <p>{t("empty")}</p>
          </WidgetMessage>
        )}
      </Widget>
    );
  }

  const monthlyTrend = data.monthlyTrend.map((entry) => ({
    ...entry,
    label: formatMonth(entry.month, locale),
  }));
  const color = GRADE_COLORS[data.grade];

  return (
    <Widget title={t("title")} tone="var(--c-gold)">
      <div className="dash-split">
        <div>
          <div className="relative flex flex-wrap items-center gap-4">
            <p className="dash-big">
              <b className="dash-ink" style={{ ["--ink" as string]: color }}>
                {data.score}
              </b>
              <span>/ 100</span>
              <strong style={{ background: color }}>{data.grade}</strong>
            </p>
            <InfoTip label={t("infoLabel")}>
              <span>{t("tooltip")}</span>
            </InfoTip>
          </div>
          <p className="my-8 text-lg text-[var(--foreground)]">
            {t(`tips.${data.improvementTip}`)}
          </p>
          <Facts
            facts={[
              {
                label: t("weeklyConsistency"),
                value: `${data.weeklyConsistency}%`,
                tooltip: {
                  label: t("weeklyConsistencyInfoLabel"),
                  body: t("weeklyConsistencyTooltip"),
                },
              },
              {
                label: t("streakQuality"),
                value: `${Math.round(data.streakQuality * 100)}%`,
                tooltip: {
                  label: t("streakQualityInfoLabel"),
                  body: t("streakQualityTooltip"),
                },
              },
              {
                label: t("longestGap"),
                value: t("days", { count: data.longestGap }),
                tooltip: {
                  label: t("longestGapInfoLabel"),
                  body: t("longestGapTooltip"),
                },
              },
              {
                label: t("recentActivity"),
                value: isRecentlyActiveFromScore(data)
                  ? t("active")
                  : t("inactive"),
                tooltip: {
                  label: t("recentActivityInfoLabel"),
                  body: t("recentActivityTooltip"),
                },
              },
            ]}
          />
        </div>

        <div className="h-[330px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyTrend} barCategoryGap="14%">
              <CartesianGrid {...CHART_GRID} />
              <XAxis {...CHART_AXIS} dataKey="label" />
              <YAxis {...CHART_AXIS} allowDecimals={false} width={36} />
              <Tooltip
                {...CHART_TOOLTIP}
                formatter={(value: any) => [
                  t("days", { count: Number(value) }),
                  t("activeDays"),
                ]}
              />
              <Bar
                dataKey="activeDays"
                fill="var(--c-gold)"
                shape={<BlockBar />}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Widget>
  );
}
