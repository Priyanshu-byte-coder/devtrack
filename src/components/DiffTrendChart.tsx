"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  DIFF_TREND_WEEKS,
  type DiffTrendResponse,
  type DiffTrendWeek,
  weekEndingLabel,
} from "@/lib/diff-trend";
import { useAccount } from "@/components/AccountContext";
import { BlockBar, CHART_AXIS, CHART_GRID } from "@/components/dashboard/chart";
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { ShownError, shownMessage } from "@/lib/shown-error";
import "@/components/dashboard/repos/repos.css";

type ChartWeek = DiffTrendWeek & { label: string };

type State =
  | { status: "loading" }
  | { status: "computing" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DiffTrendResponse };

function ChartTooltip({
  active,
  payload,
  locale,
  t,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ChartWeek }>;
  locale: string;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const week = active ? payload?.[0]?.payload : undefined;
  if (!week) return null;

  const countFormatter = new Intl.NumberFormat(locale);

  return (
    <div className="repo-tip">
      <p className="font-semibold">
        {t("diffTrend.chartTooltipWeekEnding", { date: week.label })}
      </p>
      <p>
        {t("diffTrend.chartTooltipAdded", {
          count: countFormatter.format(week.additions),
        })}
      </p>
      <p>
        {t("diffTrend.chartTooltipRemoved", {
          count: countFormatter.format(week.deletions),
        })}
      </p>
    </div>
  );
}

export default function DiffTrendChart() {
  const { selectedAccount } = useAccount();

  return (
    <DiffTrendChartContent
      key={selectedAccount ?? ""}
      selectedAccount={selectedAccount}
    />
  );
}

function DiffTrendChartContent({
  selectedAccount,
}: {
  selectedAccount: string | null;
}) {
  const t = useTranslations("repositories");
  const locale = useLocale();

  const count = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const compact = useMemo(
    () => new Intl.NumberFormat(locale, { notation: "compact" }),
    [locale]
  );
  const [state, setState] = useState<State>({ status: "loading" });

  const load = useCallback(
    (refresh = false) => {
      setState({ status: "loading" });

      const url =
        selectedAccount !== null
          ? `/api/metrics/diff-trend?accountId=${encodeURIComponent(selectedAccount)}`
          : "/api/metrics/diff-trend";

      const requestUrl = refresh
        ? `${url}${url.includes("?") ? "&" : "?"}refresh=true`
        : url;
      fetch(requestUrl)
        .then(async (r) => {
          if (r.status === 429)
            throw new ShownError(t("diffTrend.rateLimited"));
          const data = (await r.json()) as Partial<DiffTrendResponse> & {
            computing?: boolean;
          };
          if (r.status === 202 && data.computing) {
            setState({ status: "computing" });
            return;
          }
          if (!r.ok || !Array.isArray(data.weeks) || !Array.isArray(data.repos))
            throw new Error();
          setState({ status: "ready", data: data as DiffTrendResponse });
        })
        .catch((e: unknown) =>
          setState({
            status: "error",
            message: shownMessage(e, t("diffTrend.failedToLoad")),
          })
        );
    },
    [selectedAccount, t]
  );

  useEffect(() => {
    load();
  }, [load]);

  const data = state.status === "ready" ? state.data : null;

  const weeks = useMemo<ChartWeek[]>(
    () =>
      (data?.weeks ?? []).map((week) => ({
        ...week,
        label: weekEndingLabel(week.weekStart, locale),
      })),
    [data, locale]
  );

  const totals = useMemo(
    () =>
      weeks.reduce(
        (sum, week) => ({
          additions: sum.additions + week.additions,
          deletions: sum.deletions + week.deletions,
        }),
        { additions: 0, deletions: 0 }
      ),
    [weeks]
  );
  const net = totals.additions - totals.deletions;
  const repos = data?.repos ?? [];
  const pending = data?.pending ?? [];
  const unavailable = data?.unavailable ?? [];

  const again = (label: string) => (
    <button
      type="button"
      onClick={() => load(true)}
      className="nd-line nd-chip"
    >
      {label}
    </button>
  );

  return (
    <Widget title={t("diffTrend.title")} tone="var(--c-green)">
      {state.status === "loading" ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("diffTrend.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-72" />
        </div>
      ) : state.status === "computing" ? (
        <WidgetMessage action={again(t("actions.checkAgain"))}>
          <p role="status">{t("diffTrend.computingStats")}</p>
        </WidgetMessage>
      ) : state.status === "error" ? (
        <WidgetMessage error action={again(t("actions.tryAgain"))}>
          {state.message}
        </WidgetMessage>
      ) : totals.additions + totals.deletions === 0 &&
        unavailable.length > 0 &&
        pending.length === 0 ? (
        <WidgetMessage>
          <p role="status">
            {t("diffTrend.unavailable", { repos: unavailable.join(", ") })}
          </p>
        </WidgetMessage>
      ) : totals.additions + totals.deletions === 0 && pending.length === 0 ? (
        <WidgetMessage>
          {t("diffTrend.noChanges", { weeks: DIFF_TREND_WEEKS })}
        </WidgetMessage>
      ) : (
        <>
          <Facts
            facts={[
              {
                label: t("diffTrend.addedStat"),
                value: `+${compact.format(totals.additions)}`,
                color: "var(--c-green)",
              },
              {
                label: t("diffTrend.removedStat"),
                value: `−${compact.format(totals.deletions)}`,
                color: "var(--c-red)",
              },
              {
                label: t("diffTrend.netStat"),
                value: `${net < 0 ? "−" : "+"}${compact.format(Math.abs(net))}`,
              },
            ]}
          />

          <div
            className="mt-8 h-72 w-full"
            role="img"
            aria-label={t("diffTrend.chartAriaLabel", {
              additions: count.format(totals.additions),
              deletions: count.format(totals.deletions),
              weeks: DIFF_TREND_WEEKS,
            })}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeks} margin={{ top: 8, right: 8, left: 0 }}>
                <CartesianGrid {...CHART_GRID} />
                <XAxis dataKey="label" {...CHART_AXIS} minTickGap={16} />
                <YAxis
                  {...CHART_AXIS}
                  allowDecimals={false}
                  tickFormatter={(value: number) => compact.format(value)}
                  width={52}
                />
                <Tooltip
                  content={<ChartTooltip locale={locale} t={t} />}
                  cursor={{ fill: "var(--chart-cursor)" }}
                />
                <Bar
                  dataKey="additions"
                  name={t("diffTrend.addedStat")}
                  stackId="lines"
                  fill="var(--c-green)"
                  shape={<BlockBar />}
                />
                <Bar
                  dataKey="deletions"
                  name={t("diffTrend.removedStat")}
                  stackId="lines"
                  fill="var(--c-red)"
                  shape={<BlockBar />}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="nd-note mt-4">
            {repos.length > 0
              ? t("diffTrend.descriptionSpecific", {
                  repos: repos.join(", "),
                  weeks: DIFF_TREND_WEEKS,
                })
              : t("diffTrend.descriptionGeneral", { weeks: DIFF_TREND_WEEKS })}
          </p>
          {unavailable.length > 0 && (
            <p role="status" className="nd-note mt-3">
              {t("diffTrend.unavailable", { repos: unavailable.join(", ") })}
            </p>
          )}
          {pending.length > 0 && (
            <p className="nd-note mt-3">
              {t("diffTrend.stillComputingPending", {
                repos: pending.join(", "),
              })}
            </p>
          )}
        </>
      )}
    </Widget>
  );
}
