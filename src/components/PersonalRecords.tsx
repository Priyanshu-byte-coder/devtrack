"use client";

import {
  registerDashboardRefresh,
  waitForRefreshes,
} from "@/lib/dashboard-sync";
import React, { useCallback, useEffect, useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { useAccount } from "@/components/AccountContext";
import NumberWait from "@/components/shell/NumberWait";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

interface Completeness {
  complete?: boolean;
  partialReason?: string;
}

interface StreakData extends Completeness {
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
}
interface ContributionData extends Completeness {
  days: number;
  total: number;
  data: Record<string, number>;
}
interface Repo {
  name: string;
  commits: number;
  url: string;
}
interface RepoData extends Completeness {
  repos: Repo[];
}
function getBestDay(
  data: Record<string, number>,
  locale = "en"
): {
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
      dateLabel = d.toLocaleDateString(locale, {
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
function getBestWeek(
  data: Record<string, number>,
  locale = "en"
): {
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
      weekLabel = d.toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
    } else {
      weekLabel = bestWeekStr;
    }
  }
  return { count: maxCount, weekLabel };
}
function getBestMonth(
  data: Record<string, number>,
  locale = "en"
): {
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
      monthLabel = d.toLocaleDateString(locale, {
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
  const t = useTranslations("activity.personalRecords");
  const dashboard = useTranslations("dashboard");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [streak, setStreak] = useState<StreakData | null>(null);
  const [contributions, setContributions] = useState<ContributionData | null>(
    null
  );
  const [repoData, setRepoData] = useState<RepoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const fetchRecordsRequest = useRef(0);
  const fetchRecords = useCallback(
    async (sync = false) => {
      const request = ++fetchRecordsRequest.current;
      setLoading(true);
      setError(false);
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
        const reposData = (await reposRes.json()) as RepoData;
        if (request !== fetchRecordsRequest.current) return;
        setStreak(streakData);
        setContributions(contribData);
        setRepoData(reposData);
      } catch (e) {
        if (request === fetchRecordsRequest.current) {
          setError(true);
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
    if (loading || error || !streak || !contributions || !repoData) return;

    const currentRecords = {
      longest_streak: streak.complete === false ? null : (streak.longest ?? 0),
      best_day:
        contributions.complete === false
          ? null
          : getBestDay(contributions.data ?? {}).count,
      best_week:
        contributions.complete === false
          ? null
          : getBestWeek(contributions.data ?? {}).count,
      best_month:
        contributions.complete === false
          ? null
          : getBestMonth(contributions.data ?? {}).count,
      busiest_repo:
        repoData.complete === false
          ? null
          : getBusiestRepo(repoData.repos ?? []).count,
    };

    let triggerConfetti = false;
    const storagePrefix = `devtrack_records_${selectedAccount ?? "default"}_`;

    for (const [key, currentValue] of Object.entries(currentRecords)) {
      // An incomplete scan cannot establish or replace a verified record.
      if (currentValue === null) continue;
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
  }, [loading, error, streak, contributions, repoData, selectedAccount]);
  const bestDay = getBestDay(contributions?.data ?? {}, locale);
  const bestWeek = getBestWeek(contributions?.data ?? {}, locale);
  const bestMonth = getBestMonth(contributions?.data ?? {}, locale);
  const busiestRepo = getBusiestRepo(repoData?.repos ?? []);
  const partialLabel = (source: Completeness | null) =>
    source?.complete === false
      ? dashboard("commitsChart.partialHistory", {
          reason: serverMessage(
            locale,
            source.partialReason,
            dashboard("commitsChart.partialReasonDefault")
          ),
        })
      : null;
  const records: Array<{
    label: string;
    color: string;
    value: number;
    unit: "days" | "commits";
    subtext: string;
    partial: string | null;
    href?: string | null;
  }> = [
    {
      label: t("longestStreak"),
      color: "var(--c-orange)",
      value: streak?.longest ?? 0,
      partial: partialLabel(streak),
      unit: "days",
      subtext: t("allTime"),
    },
    {
      label: t("bestDay"),
      color: "var(--c-cyan)",
      value: bestDay.count,
      partial: partialLabel(contributions),
      unit: "commits",
      subtext: bestDay.dateLabel ?? "—",
    },
    {
      label: t("bestWeek"),
      color: "var(--c-green)",
      value: bestWeek.count,
      partial: partialLabel(contributions),
      unit: "commits",
      subtext: bestWeek.weekLabel
        ? t("weekOf", { date: bestWeek.weekLabel })
        : "—",
    },
    {
      label: t("bestMonth"),
      color: "var(--c-gold)",
      value: bestMonth.count,
      partial: partialLabel(contributions),
      unit: "commits",
      subtext: bestMonth.monthLabel ?? "—",
    },
    {
      label: t("busiestRepo"),
      color: "var(--c-purple)",
      value: busiestRepo.count,
      partial: partialLabel(repoData),
      unit: "commits",
      subtext: busiestRepo.repoLabel ?? "—",
      href: busiestRepo.repoUrl,
    },
  ];
  return (
    <Widget title={t("title")} tone="var(--c-orange)" busy={loading}>
      {error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={() => fetchRecords()}
              className="nd-btn nd-btn-alt"
            >
              {t("tryAgain")}
            </button>
          }
        >
          {t("loadFailed")}
        </WidgetMessage>
      ) : (
        <ul className="nd-stats hq-records">
          {records.map(
            ({ label, color, value, unit, subtext, partial, href }) => (
              <li key={label}>
                <b className="dash-ink" style={{ ["--ink" as string]: color }}>
                  {loading ? <NumberWait /> : value}
                </b>
                <strong>{label}</strong>
                {!loading && (
                  <>
                    <br />
                    {t(unit, { count: value })},{" "}
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nd-link"
                        aria-label={t("openRepo", { repo: subtext })}
                      >
                        {subtext}
                      </a>
                    ) : (
                      subtext
                    )}
                    {partial && (
                      <>
                        <br />
                        <span className="nd-note" title={partial}>
                          {dashboard("partialWeek")}
                        </span>
                      </>
                    )}
                  </>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </Widget>
  );
}
