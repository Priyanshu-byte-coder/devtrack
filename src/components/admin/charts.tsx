"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CHART_AXIS,
  CHART_GRID,
  CHART_TOOLTIP,
  chartDay,
} from "@/components/dashboard/chart";

const day = chartDay("en");
const AXIS = { ...CHART_AXIS, tick: { ...CHART_AXIS.tick, fontSize: 13 } };
const MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };

export function SignupsChart({
  data,
}: {
  data: { day: string; count: number }[];
}) {
  const total = data.reduce((sum, { count }) => sum + count, 0);
  return (
    <div
      className="adm-chart"
      role="img"
      aria-label={`${total} sign-ups in the last ${data.length} days`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={MARGIN} accessibilityLayer={false}>
          <CartesianGrid {...CHART_GRID} />
          <XAxis dataKey="day" tickFormatter={day} minTickGap={32} {...AXIS} />
          <YAxis allowDecimals={false} width={36} {...AXIS} />
          <Tooltip {...CHART_TOOLTIP} labelFormatter={day} />
          <Bar
            dataKey="count"
            name="Sign-ups"
            fill="var(--adm-chart)"
            maxBarSize={24}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ActiveChart({
  data,
}: {
  data: { day: string; active_7d: number }[];
}) {
  const first = data[0];
  const last = data[data.length - 1];
  return (
    <div
      className="adm-chart"
      role="img"
      aria-label={`${first.active_7d} weekly active people on ${day(first.day)}, ${last.active_7d} on ${day(last.day)}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={MARGIN} accessibilityLayer={false}>
          <CartesianGrid {...CHART_GRID} />
          <XAxis dataKey="day" tickFormatter={day} minTickGap={32} {...AXIS} />
          <YAxis allowDecimals={false} width={44} {...AXIS} />
          <Tooltip {...CHART_TOOLTIP} labelFormatter={day} />
          <Line
            dataKey="active_7d"
            name="Active in 7 days"
            stroke="var(--adm-chart)"
            strokeWidth={2}
            dot={data.length === 1}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** First place is at the top. */
export function RankChart({ data }: { data: { day: string; rank: number }[] }) {
  const first = data[0];
  const last = data[data.length - 1];
  return (
    <div
      className="adm-chart"
      role="img"
      aria-label={`Rank ${first.rank} on ${day(first.day)}, rank ${last.rank} on ${day(last.day)}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={MARGIN} accessibilityLayer={false}>
          <CartesianGrid {...CHART_GRID} />
          <XAxis dataKey="day" tickFormatter={day} minTickGap={32} {...AXIS} />
          <YAxis
            reversed
            allowDecimals={false}
            interval={0}
            domain={["dataMin", "dataMax"]}
            width={44}
            {...AXIS}
          />
          <Tooltip {...CHART_TOOLTIP} labelFormatter={day} />
          <Line
            dataKey="rank"
            name="Rank"
            stroke="var(--adm-chart)"
            strokeWidth={2}
            dot={data.length === 1}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
