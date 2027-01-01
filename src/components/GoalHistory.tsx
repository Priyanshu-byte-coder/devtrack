"use client";

import { useEffect, useState, useCallback } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { ChevronDown } from "lucide-react";
import { WidgetMessage } from "@/components/dashboard/Widget";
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
  const locale = useLocale();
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
      if (res.status === 401) {
        setError(t("errors.unauthorized"));
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(serverMessage(locale, data.error, th("loadFailed")));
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
  }, [t, th, locale]);

  // Fetch only when the section is first opened
  useEffect(() => {
    if (open && !fetched) {
      fetchHistory();
    }
  }, [open, fetched, fetchHistory]);

  return (
    <div className="mt-10">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="nd-line nd-chip !min-h-11"
        aria-expanded={open}
        aria-controls="goal-history-panel"
      >
        {th("toggle")}
        <ChevronDown
          className={`h-5 w-5 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div id="goal-history-panel" className="mt-4">
          {loading && (
            <div role="status" aria-live="polite" aria-busy="true">
              <span className="sr-only">{th("loading")}</span>
              <div aria-hidden="true" className="dash-wait h-32" />
            </div>
          )}

          {error && !loading && (
            <WidgetMessage
              error
              action={
                <button
                  type="button"
                  onClick={fetchHistory}
                  className="nd-line nd-chip"
                >
                  {th("retry")}
                </button>
              }
            >
              {error}
            </WidgetMessage>
          )}

          {!loading && !error && fetched && history.length === 0 && (
            <p className="text-lg">{th("empty")}</p>
          )}

          {!loading && !error && history.length > 0 && (
            <ul className="dash-items" aria-label={th("listAriaLabel")}>
              {history.map((entry) => {
                const pct =
                  entry.target > 0
                    ? Math.min((entry.achieved / entry.target) * 100, 100)
                    : 0;
                const formattedStart = format.dateTime(
                  new Date(entry.period_start),
                  { month: "short", day: "numeric", year: "numeric" }
                );
                const unitLabel = formatGoalUnit(
                  entry.goal_unit,
                  entry.target,
                  (unit, count) => t(`units.${unit}`, { count })
                );

                return (
                  <li
                    key={entry.id}
                    className="!py-5"
                    style={{
                      ["--tone" as string]: entry.completed
                        ? "var(--c-green)"
                        : "#59618a",
                    }}
                  >
                    <p className="dash-name">{entry.goal_title}</p>
                    <p className="dash-tags mb-3">
                      <span
                        data-good={entry.completed || undefined}
                        data-bad={!entry.completed || undefined}
                      >
                        {entry.completed
                          ? th("completed")
                          : th("missedCount", {
                              achieved: entry.achieved,
                              target: entry.target,
                            })}
                      </span>
                      <span>{th("weekOf", { date: formattedStart })}</span>
                      <span>
                        {entry.achieved}/{entry.target} {unitLabel}
                      </span>
                    </p>
                    <div className="dash-meter !h-5">
                      <span style={{ width: `${pct}%` }} />
                    </div>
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
