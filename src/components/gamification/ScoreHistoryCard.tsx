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
    <section
      className="px-frame mb-8 bg-[var(--card)] p-5 sm:p-6"
      aria-labelledby={`${chartId}-heading`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id={`${chartId}-heading`}
            className="font-pixel text-sm uppercase text-[var(--card-foreground)]"
          >
            Score history
          </h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Daily DevTrack score and leaderboard rank. Rank can change as the
            leaderboard changes.
          </p>
        </div>
        <nav aria-label="Score history period" className="flex gap-2">
          {PERIODS.map(({ value, label }) => (
            <Link
              key={value}
              href={`/u/${encodeURIComponent(login)}?scorePeriod=${value}`}
              aria-current={period === value ? "page" : undefined}
              className={`border px-3 py-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                period === value
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "border-[var(--border)] bg-[var(--control)] text-[var(--card-foreground)] hover:border-[var(--accent)]"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {!hasHistory ? (
        <p
          className="mt-5 border border-[var(--border)] bg-[var(--control)] px-4 py-6 text-center text-sm text-[var(--muted-foreground)]"
          role="status"
        >
          Score history will appear after more daily snapshots are collected.
        </p>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 bg-[var(--accent)]"
              />
              Score (0–1000)
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 bg-[var(--success)]"
              />
              Rank (lower is better)
            </span>
          </div>
          <div
            className="mt-3 h-64 w-full"
            role="group"
            aria-label={`Score and rank chart for @${login}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={points}
                margin={{ top: 12, right: 8, left: -12, bottom: 4 }}
                accessibilityLayer
              >
                <CartesianGrid
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="capturedOn"
                  tickFormatter={(value: string) => formatDate(value, locale)}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  yAxisId="score"
                  domain={[0, 1000]}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  width={38}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="rank"
                  orientation="right"
                  domain={[1, "dataMax"]}
                  reversed
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  width={38}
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
                    backgroundColor: "var(--card)",
                    border: "1px solid var(--border)",
                    color: "var(--card-foreground)",
                  }}
                />
                <Line
                  yAxisId="score"
                  type="monotone"
                  dataKey="score"
                  name="score"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
                <Line
                  yAxisId="rank"
                  type="monotone"
                  dataKey="rank"
                  name="rank"
                  stroke="var(--success)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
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
