"use client";

import { useEffect, useState, useCallback } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { formatGoalUnit } from "@/lib/goal-tracker";

interface GoalHistoryEntry {
  id: string;
  goal_id: string;
  goal_title: string;
  goal_unit: string;
  period_start: string;
  period_end: string;
  target: number;
  achieved: number;
  completed: boolean;
}

export default function GoalHistory() {
  const t = useTranslations("goals");
  const th = useTranslations("goals.history");
  const format = useFormatter();
  const [history, setHistory] = useState<GoalHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState(false);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/goals/history");
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? th("loadFailed"));
        return;
      }
      const data: { history: GoalHistoryEntry[] } = await res.json();
      setHistory(data.history ?? []);
      setFetched(true);
    } catch {
      setError(th("loadNetwork"));
    } finally {
      setLoading(false);
    }
  }, [th]);

  // Fetch only when the section is first opened
  useEffect(() => {
    if (open && !fetched) {
      fetchHistory();
    }
  }, [open, fetched, fetchHistory]);

  return (
    <div className="mt-6 border-t border-[var(--border)] pt-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-sm font-semibold text-[var(--card-foreground)] hover:text-[var(--accent)] transition-colors"
        aria-expanded={open}
        aria-controls="goal-history-panel"
      >
        <span>{th("toggle")}</span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className={`w-4 h-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <div id="goal-history-panel" className="mt-3">
          {loading && (
            <div
              role="status"
              aria-live="polite"
              aria-busy="true"
              className="space-y-3"
            >
              <span className="sr-only">{th("loading")}</span>
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className="h-12 rounded-lg bg-[var(--card-muted)] animate-pulse"
                />
              ))}
            </div>
          )}

          {error && !loading && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[var(--destructive)] flex items-center justify-between gap-2">
              <span>⚠️ {error}</span>
              <button
                type="button"
                onClick={fetchHistory}
                className="underline hover:opacity-70 font-medium"
              >
                {th("retry")}
              </button>
            </div>
          )}

          {!loading && !error && fetched && history.length === 0 && (
            <p className="text-sm text-[var(--muted-foreground)]">
              {th("empty")}
            </p>
          )}

          {!loading && !error && history.length > 0 && (
            <ul className="space-y-2" aria-label={th("listAriaLabel")}>
              {history.map((entry) => {
                const pct =
                  entry.target > 0
                    ? Math.min(
                        Math.round((entry.achieved / entry.target) * 100),
                        100
                      )
                    : 0;
                // Archived periods are UTC calendar boundaries, not local instants.
                const formattedStart = format.dateTime(
                  new Date(entry.period_start),
                  {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                  }
                );
                const unitLabel = formatGoalUnit(
                  entry.goal_unit,
                  entry.target,
                  (unit, count) => t(`units.${unit}`, { count })
                );

                return (
                  <li
                    key={entry.id}
                    className="rounded-lg border border-[var(--border)] bg-[var(--control)] px-3 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="text-base leading-none"
                          aria-label={
                            entry.completed ? th("completed") : th("missed")
                          }
                        >
                          {entry.completed ? "✅" : "❌"}
                        </span>
                        <span className="text-sm font-medium text-[var(--card-foreground)] truncate">
                          {entry.goal_title}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full ${
                          entry.completed
                            ? "bg-success/15 text-success"
                            : "bg-destructive/10 text-[var(--destructive)]"
                        }`}
                      >
                        {entry.completed
                          ? th("completed")
                          : th("missedCount", {
                              achieved: entry.achieved,
                              target: entry.target,
                            })}
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--card-muted)]">
                      <div
                        className={`h-full rounded-full ${
                          entry.completed ? "bg-success" : "bg-accent/50"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
                      {th("weekOf", { date: formattedStart })} &middot;{" "}
                      {entry.achieved}/{entry.target} {unitLabel}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
