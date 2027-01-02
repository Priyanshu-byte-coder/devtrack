"use client";

import { useRouter } from "next/navigation";
import type { ReactElement } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
import { isAlone, withGaps, type DayRow } from "./chart-days";

/** Series colours, in order. Checked for colour blindness in both themes. */
const SERIES = [1, 2, 3, 4].map((n) => `var(--adm-series-${n})`);

const day = chartDay("en");
const AXIS = { ...CHART_AXIS, tick: { ...CHART_AXIS.tick, fontSize: 13 } };
const MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };
const X = { dataKey: "day", tickFormatter: day, minTickGap: 32, ...AXIS };

function Frame({
  label,
  small,
  children,
}: {
  label: string;
  small?: boolean;
  children: ReactElement;
}) {
  return (
    <div className="adm-chart" data-small={small} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

/** UTC, like the rest of the panel. */
const clock = (hour: string) =>
  `${new Date(hour).toISOString().slice(11, 13)}:00`;

const PER = {
  hour: { tick: clock, tip: clock },
  day: { tick: day, tip: day },
  week: { tick: day, tip: (value: string) => `Week of ${day(value)}` },
};

export function SignupsChart({
  data,
  per = "day",
}: {
  /** `from` is when the hour, day or week starts. */
  data: { from: string; count: number }[];
  per?: keyof typeof PER;
}) {
  const total = data.reduce((sum, { count }) => sum + count, 0);
  const { tick, tip } = PER[per];
  return (
    <Frame label={`${total} sign-ups, ${data.length} ${per}s`}>
      <BarChart data={data} margin={MARGIN} accessibilityLayer={false}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...X} dataKey="from" tickFormatter={tick} />
        <YAxis allowDecimals={false} width={36} {...AXIS} />
        <Tooltip {...CHART_TOOLTIP} labelFormatter={tip} />
        <Bar
          dataKey="count"
          name="Sign-ups"
          fill="var(--adm-chart)"
          maxBarSize={24}
          isAnimationActive={false}
        />
      </BarChart>
    </Frame>
  );
}

const lonelyDot = (rows: DayRow[], key: string) =>
  function Dot(point: {
    index: number;
    cx?: number;
    cy?: number;
    stroke?: string;
  }) {
    return isAlone(rows, point.index, key) ? (
      <circle
        key={point.index}
        cx={point.cx}
        cy={point.cy}
        r={3}
        fill={point.stroke}
      />
    ) : (
      <g key={point.index} />
    );
  };

/** One line per series, with a gap where a day wasn't saved. */
export function DaysChart({
  data,
  series,
  label,
  fromZero = true,
  small,
  max,
  step,
}: {
  data: DayRow[];
  series: { key: string; name: string }[];
  label: string;
  fromZero?: boolean;
  small?: boolean;
  /** The same top for graphs that are read next to each other. */
  max?: number;
  /** Days between two points. */
  step?: number;
}) {
  const rows = withGaps(data, step);
  return (
    <Frame label={label} small={small}>
      <LineChart data={rows} margin={MARGIN} accessibilityLayer={false}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...X} />
        <YAxis
          allowDecimals={false}
          width={44}
          domain={[fromZero ? 0 : "auto", max ?? "auto"]}
          tickCount={small ? 3 : 5}
          {...AXIS}
        />
        <Tooltip {...CHART_TOOLTIP} labelFormatter={day} />
        {series.length > 1 && (
          <Legend
            verticalAlign="top"
            align="left"
            iconType="plainline"
            wrapperStyle={{ paddingBottom: 8 }}
            formatter={(name: string) => (
              <span className="adm-legend">{name}</span>
            )}
          />
        )}
        {series.map(({ key, name }, i) => (
          <Line
            key={key}
            dataKey={key}
            name={name}
            stroke={series.length > 1 ? SERIES[i] : "var(--adm-chart)"}
            strokeWidth={2}
            dot={lonelyDot(rows, key)}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </Frame>
  );
}

/** First place is at the top. */
export function RankChart({
  data,
  players = [{ key: "rank", name: "Rank" }],
}: {
  data: DayRow[];
  players?: { key: string; name: string }[];
}) {
  const rows = withGaps(data);
  return (
    <Frame
      label={`Rank of ${players.map(({ name }) => name).join(", ")} over ${data.length} days`}
    >
      <LineChart data={rows} margin={MARGIN} accessibilityLayer={false}>
        <CartesianGrid {...CHART_GRID} />
        <XAxis {...X} />
        <YAxis
          reversed
          allowDecimals={false}
          interval={0}
          domain={["dataMin", "dataMax"]}
          width={44}
          {...AXIS}
        />
        <Tooltip {...CHART_TOOLTIP} labelFormatter={day} />
        {players.length > 1 && (
          <Legend
            verticalAlign="top"
            align="left"
            iconType="plainline"
            wrapperStyle={{ paddingBottom: 8 }}
            formatter={(name: string) => (
              <span className="adm-legend">{name}</span>
            )}
          />
        )}
        {players.map(({ key, name }, i) => (
          <Line
            key={key}
            dataKey={key}
            name={name}
            stroke={players.length > 1 ? SERIES[i] : "var(--adm-chart)"}
            strokeWidth={2}
            dot={lonelyDot(rows, key)}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </Frame>
  );
}

/** A click opens the players of a bar; the table has the same links. */
export function ScoreChart({
  data,
}: {
  data: { range: string; count: number; href: string }[];
}) {
  const router = useRouter();
  return (
    <Frame label="Listed players per 100 points of score">
      <BarChart
        data={data}
        margin={MARGIN}
        barCategoryGap={2}
        accessibilityLayer={false}
      >
        <CartesianGrid {...CHART_GRID} />
        <XAxis dataKey="range" minTickGap={4} {...AXIS} />
        <YAxis allowDecimals={false} width={36} {...AXIS} />
        <Tooltip {...CHART_TOOLTIP} />
        <Bar
          dataKey="count"
          name="Players"
          fill="var(--adm-chart)"
          cursor="pointer"
          isAnimationActive={false}
          onClick={(_: unknown, index: number) => router.push(data[index].href)}
        />
      </BarChart>
    </Frame>
  );
}
