"use client";

import Link from "@/components/Link";
import { formatDate as formatAppDate } from "@/lib/date-utils";
import type { ScoreHistoryPoint } from "@/lib/gamification/queries";
import type { BadgeBoardPeriod } from "@/lib/gamification/queries";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const PERIODS: { value: BadgeBoardPeriod; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "all", label: "All time" },
];

const TICK = { fontSize: 16, fill: "var(--muted-foreground)" };

function formatDate(
  date: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = {}
) {
  return formatAppDate(`${date}T00:00:00Z`, locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...options,
  });
}

export default function ScoreHistoryCard({
  login,
  period,
  points,
  locale,
}: {
  login: string;
  period: BadgeBoardPeriod;
  points: ScoreHistoryPoint[];
  locale: string;
}) {
  const hasHistory = points.length >= 2;
  const chartId = `score-history-${login.toLowerCase()}`;

  return (
    <section className="nd-section" aria-labelledby={`${chartId}-heading`}>
      <div className="pf-title">
        <h2 id={`${chartId}-heading`} className="nd-h2">
          Score history
        </h2>
        <nav aria-label="Score history period" className="pf-choice">
          {PERIODS.map(({ value, label }) => (
            <Link
              key={value}
              href={`/u/${encodeURIComponent(login)}?scorePeriod=${value}`}
              aria-current={period === value ? "page" : undefined}
              scroll={false}
              className="nd-line nd-chip pf-line-tier"
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {!hasHistory ? (
        <p className="pf-empty" role="status">
          Score history will appear after more daily snapshots are collected.
        </p>
      ) : (
        <>
          <p className="pf-legend">
            <span data-line="score">Score, out of 1000</span>
            <span data-line="rank">Rank, lower is better</span>
          </p>
          <div
            className="pf-chart"
            role="group"
            aria-label={`Score and rank chart for @${login}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={points}
                margin={{ top: 12, right: 0, left: 0, bottom: 4 }}
                accessibilityLayer
              >
                <CartesianGrid stroke="var(--chart-line)" vertical={false} />
                <XAxis
                  dataKey="capturedOn"
                  tickFormatter={(value: string) => formatDate(value, locale)}
                  tick={TICK}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={36}
                  tickMargin={14}
                  height={44}
                />
                <YAxis
                  yAxisId="score"
                  domain={[
                    (min: number) => Math.max(0, Math.floor(min / 100) * 100),
                    (max: number) =>
                      Math.min(1000, Math.ceil((max + 1) / 100) * 100),
                  ]}
                  tick={TICK}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="rank"
                  orientation="right"
                  domain={[1, (max: number) => max + 2]}
                  reversed
                  tick={TICK}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                  allowDecimals={false}
                />
                <Tooltip
                  labelFormatter={(label) =>
                    formatDate(String(label), locale, {
                      year: "numeric",
                    })
                  }
                  formatter={(value, name) => [
                    name === "rank" ? `#${value}` : value,
                    name === "rank" ? "Rank" : "Score",
                  ]}
                  contentStyle={{
                    background: "var(--plate)",
                    border: "2px solid var(--tier)",
                    fontSize: 16,
                  }}
                />
                <Line
                  yAxisId="rank"
                  type="stepAfter"
                  dataKey="rank"
                  name="rank"
                  stroke="oklch(from var(--c-cyan) min(l, var(--edge-l)) c h)"
                  strokeWidth={4}
                  strokeDasharray="8 6"
                  dot={false}
                />
                <Line
                  yAxisId="score"
                  type="stepAfter"
                  dataKey="score"
                  name="score"
                  stroke="oklch(from var(--tier) min(l, var(--edge-l)) c h)"
                  strokeWidth={8}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {/* A table never shrinks below its content width, so sr-only's
              1px width can't contain it: on its own it stretches the mobile
              layout viewport. The block wrapper clips it instead. */}
          <div className="sr-only">
            <table>
              <caption>
                Daily DevTrack score and rank history for @{login}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Score</th>
                  <th scope="col">Rank</th>
                  <th scope="col">Tier</th>
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.capturedOn}>
                    <td>{formatDate(point.capturedOn, locale, { year: "numeric" })}</td>
                    <td>{point.score}</td>
                    <td>{point.rank}</td>
                    <td>{point.tier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
