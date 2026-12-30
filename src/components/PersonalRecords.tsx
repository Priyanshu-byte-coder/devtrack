"use client";

import {
  registerDashboardRefresh,
  waitForRefreshes,
} from "@/lib/dashboard-sync";
import React, { useCallback, useEffect, useState, useRef } from "react";
import { useAccount } from "@/components/AccountContext";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

interface StreakData {
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
}
interface ContributionData {
  days: number;
  total: number;
  data: Record<string, number>;
}
interface Repo {
  name: string;
  commits: number;
  url: string;
}
function getBestDay(data: Record<string, number>): {
  count: number;
  dateLabel: string | null;
} {
  let maxCount = 0;
  let bestDateStr: string | null = null;
  for (const [dateStr, count] of Object.entries(data)) {
    if (count > maxCount) {
      maxCount = count;
      bestDateStr = dateStr;
    }
  }
  let dateLabel: string | null = null;
  if (bestDateStr) {
    const parts = bestDateStr.split("-").map(Number);
    if (parts.length === 3) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
      dateLabel = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
    } else {
      dateLabel = bestDateStr;
    }
  }
  return { count: maxCount, dateLabel };
}
function getBestWeek(data: Record<string, number>): {
  count: number;
  weekLabel: string | null;
} {
  const weeks: Record<string, number> = {};
  for (const [dateStr, count] of Object.entries(data)) {
    const parts = dateStr.split("-").map(Number);
    if (parts.length === 3) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
      const day = d.getUTCDay(); // 0 is Sunday, 1 is Monday
      const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1); // Monday week start
      const weekStart = new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff)
      );
      const weekStr = weekStart.toISOString().slice(0, 10);
      weeks[weekStr] = (weeks[weekStr] ?? 0) + count;
    }
  }
  let maxCount = 0;
  let bestWeekStr: string | null = null;
  for (const [weekStr, count] of Object.entries(weeks)) {
    if (count > maxCount) {
      maxCount = count;
      bestWeekStr = weekStr;
    }
  }
  let weekLabel: string | null = null;
  if (bestWeekStr) {
    const parts = bestWeekStr.split("-").map(Number);
    if (parts.length === 3) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
      weekLabel = `Week of ${d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })}`;
    } else {
      weekLabel = bestWeekStr;
    }
  }
  return { count: maxCount, weekLabel };
}
function getBestMonth(data: Record<string, number>): {
  count: number;
  monthLabel: string | null;
} {
  const months: Record<string, number> = {};
  for (const [dateStr, count] of Object.entries(data)) {
    const monthKey = dateStr.slice(0, 7); // YYYY-MM
    months[monthKey] = (months[monthKey] ?? 0) + count;
  }
  let maxCount = 0;
  let bestMonthKey: string | null = null;
  for (const [mKey, count] of Object.entries(months)) {
    if (count > maxCount) {
      maxCount = count;
      bestMonthKey = mKey;
    }
  }
  let monthLabel: string | null = null;
  if (bestMonthKey) {
    const parts = bestMonthKey.split("-").map(Number);
    if (parts.length === 2) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, 1));
      monthLabel = d.toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    } else {
      monthLabel = bestMonthKey;
    }
  }
  return { count: maxCount, monthLabel };
}
function getBusiestRepo(repos: Repo[]): {
  count: number;
  repoLabel: string | null;
  repoUrl: string | null;
} {
  if (!repos || repos.length === 0) {
    return { count: 0, repoLabel: null, repoUrl: null };
  }
  const best = repos[0];
  if (!best) {
    return { count: 0, repoLabel: null, repoUrl: null };
  }
  const shortName = best.name.split("/")[1] ?? best.name;
  return {
    count: best.commits,
    repoLabel: shortName,
    repoUrl: best.url ?? null,
  };
}
export default function PersonalRecords() {
  const { selectedAccount } = useAccount();
  const [streak, setStreak] = useState<StreakData | null>(null);
  const [contributions, setContributions] = useState<ContributionData | null>(
    null
  );
  const [repos, setRepos] = useState<Repo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetchRecordsRequest = useRef(0);
  const fetchRecords = useCallback(
    async (sync = false) => {
      const request = ++fetchRecordsRequest.current;
      setLoading(true);
      setError(null);
      try {
        const paramStreak =
          selectedAccount !== null
            ? `?accountId=${encodeURIComponent(selectedAccount)}`
            : "";
        const paramContrib =
          selectedAccount !== null
            ? `&accountId=${encodeURIComponent(selectedAccount)}`
            : "";
        const [streakRes, contribRes, reposRes] = await waitForRefreshes([
          fetch(`/api/metrics/streak${paramStreak}`),
          fetch(`/api/metrics/contributions?days=365${paramContrib}`),
          fetch(`/api/metrics/repos?days=365${paramContrib}`),
        ]);
        if (!streakRes.ok || !contribRes.ok || !reposRes.ok) {
          throw new Error("Failed to fetch personal records data");
        }
        const streakData = (await streakRes.json()) as StreakData;
        const contribData = (await contribRes.json()) as ContributionData;
        const reposData = (await reposRes.json()) as { repos: Repo[] };
        if (request !== fetchRecordsRequest.current) return;
        setStreak(streakData);
        setContributions(contribData);
        setRepos(reposData.repos ?? []);
      } catch (e) {
        if (request === fetchRecordsRequest.current) {
          setError(
            "We couldn't load your personal records right now. Please try again in a moment."
          );
        }
        if (sync) throw e;
      } finally {
        if (request === fetchRecordsRequest.current) {
          setLoading(false);
        }
      }
    },
    [selectedAccount]
  );
  useEffect(
    () => registerDashboardRefresh(() => fetchRecords(true)),
    [fetchRecords]
  );

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  useEffect(() => {
    if (loading || error || !streak || !contributions) return;

    const currentRecords = {
      longest_streak: streak.longest ?? 0,
      best_day: getBestDay(contributions.data ?? {}).count,
      best_week: getBestWeek(contributions.data ?? {}).count,
      best_month: getBestMonth(contributions.data ?? {}).count,
      busiest_repo: getBusiestRepo(repos).count,
    };

    let triggerConfetti = false;
    const storagePrefix = `devtrack_records_${selectedAccount ?? "default"}_`;

    for (const [key, currentValue] of Object.entries(currentRecords)) {
      const storageKey = `${storagePrefix}${key}`;
      const prevValueStr = sessionStorage.getItem(storageKey);

      if (prevValueStr === null) {
        sessionStorage.setItem(storageKey, String(currentValue));
      } else {
        const prevValue = Number(prevValueStr);
        if (currentValue > prevValue) {
          triggerConfetti = true;
          sessionStorage.setItem(storageKey, String(currentValue));
        } else if (currentValue < prevValue) {
          sessionStorage.setItem(storageKey, String(currentValue));
        }
      }
    }

    if (triggerConfetti) {
      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!prefersReducedMotion) {
        import("canvas-confetti").then((module) => {
          const confetti = module.default;
          confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        });
      }
    }
  }, [loading, error, streak, contributions, repos, selectedAccount]);
  const bestDay = getBestDay(contributions?.data ?? {});
  const bestWeek = getBestWeek(contributions?.data ?? {});
  const bestMonth = getBestMonth(contributions?.data ?? {});
  const busiestRepo = getBusiestRepo(repos);
  const records: Array<{
    label: string;
    color: string;
    value: number;
    unit: string;
    subtext: string;
    href?: string | null;
  }> = [
    {
      label: "Longest Streak",
      color: "var(--c-orange)",
      value: streak?.longest ?? 0,
      unit: "days",
      subtext: "all time",
    },
    {
      label: "Best Day",
      color: "var(--c-cyan)",
      value: bestDay.count,
      unit: "commits",
      subtext: bestDay.dateLabel ?? "—",
    },
    {
      label: "Best Week",
      color: "var(--c-green)",
      value: bestWeek.count,
      unit: "commits",
      subtext: bestWeek.weekLabel ?? "—",
    },
    {
      label: "Most Active Month",
      color: "var(--c-gold)",
      value: bestMonth.count,
      unit: "commits",
      subtext: bestMonth.monthLabel ?? "—",
    },
    {
      label: "Busiest Repo",
      color: "var(--c-purple)",
      value: busiestRepo.count,
      unit: "commits",
      subtext: busiestRepo.repoLabel ?? "—",
      href: busiestRepo.repoUrl,
    },
  ];
  return (
    <Widget title="Personal records" tone="var(--c-orange)" busy={loading}>
      {error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={() => fetchRecords()}
              className="nd-btn nd-btn-alt"
            >
              Try again
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : (
        <ul className="nd-stats hq-records">
          {records.map(({ label, color, value, unit, subtext, href }) => (
            <li key={label}>
              <b style={{ color }}>
                {loading ? <span className="hq-wait">00</span> : value}
              </b>
              <strong>{label}</strong>
              {!loading && (
                <>
                  <br />
                  {unit},{" "}
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nd-link"
                      aria-label={`Open ${subtext} on GitHub`}
                    >
                      {subtext}
                    </a>
                  ) : (
                    subtext
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}
