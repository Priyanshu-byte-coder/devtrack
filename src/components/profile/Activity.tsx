import type { CSSProperties } from "react";
import { bestDay, dayLevel, formatDay, type ActiveDay } from "./days";

const BAR_BLOCKS = 10;

/** One column of blocks per day, for windows short enough to read that way. */
function DayBars({ days, unit }: { days: ActiveDay[]; unit: string }) {
  const best = bestDay(days);
  if (!best) return null;
  const total = days.reduce((sum, day) => sum + day.count, 0);
  return (
    <>
      <div
        role="img"
        aria-label={`${unit}s per day over the last ${days.length} days: ${total} in total, best day ${best.count} on ${formatDay(best.date)}.`}
        className="pf-bars"
      >
        {days.map((day) => (
          <span
            key={day.date}
            title={`${formatDay(day.date)}: ${day.count} ${unit}${day.count === 1 ? "" : "s"}`}
            data-best={day === best || undefined}
            style={
              {
                "--blocks": day.count
                  ? Math.max(
                      1,
                      Math.round((day.count / best.count) * BAR_BLOCKS)
                    )
                  : 0,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <p className="pf-axis">
        <span>{formatDay(days[0].date)}</span>
        <span data-best="">
          Best: {best.count} on {formatDay(best.date)}
        </span>
        <span>Today</span>
      </p>
    </>
  );
}

/** The last 30 days of a member: commits, active days, best day and PRs. */
export default function Activity({
  days,
  commits,
  pullRequests,
}: {
  days: ActiveDay[];
  /** Null for the ones the member keeps private. */
  commits: number | null;
  pullRequests: number | null;
}) {
  const numbers = [
    commits !== null && { label: "Commits", value: commits },
    commits !== null && {
      label: "Active days",
      value: days.filter((day) => day.count > 0).length,
    },
    commits !== null && { label: "Best day", value: bestDay(days)?.count ?? 0 },
    pullRequests !== null && {
      label: "Pull requests, all time",
      value: pullRequests,
    },
  ];
  return (
    <section className="nd-section" aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="nd-h2">
        {commits === null ? "Pull requests" : `Last ${days.length} days`}
      </h2>
      <ul className="nd-stats pf-numbers">
        {numbers.map(
          (number) =>
            number && (
              <li key={number.label}>
                <b>{number.value.toLocaleString("en-US")}</b>
                {number.label}
              </li>
            )
        )}
      </ul>
      {commits === 0 && (
        <p className="pf-empty">
          No public commits in the last {days.length} days.
        </p>
      )}
      <DayBars days={days} unit="commit" />
    </section>
  );
}

/** GitHub's year grid across the page: a column per week, Sunday on top. */
export function YearGrid({ days }: { days: ActiveDay[] }) {
  const max = Math.max(1, ...days.map((day) => day.count));
  const firstWeekday = new Date(`${days[0].date}T00:00:00Z`).getUTCDay();
  return (
    <div
      role="img"
      aria-label={`Daily contributions over the last year, busiest day ${max}`}
      className="pf-year"
    >
      {days.map((day, i) => (
        <span
          key={day.date}
          title={`${formatDay(day.date)}: ${day.count} contribution${day.count === 1 ? "" : "s"}`}
          data-level={dayLevel(day.count, max)}
          style={i === 0 ? { gridRowStart: firstWeekday + 1 } : undefined}
        />
      ))}
    </div>
  );
}
