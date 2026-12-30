"use client";

import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import dynamic from "next/dynamic";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import PageHeader from "@/components/shell/PageHeader";
import type { RepoHealthScore } from "@/types/repo-health";
import {
  buildRadarData,
  generateInsights,
  gradeLetter,
} from "@/lib/repo-health-insights";
import { parseGitHubRateLimit } from "@/lib/github-rate-limit-client";
import RepoHealthCard from "@/components/repo-health/RepoHealthCard";
import RepoHealthBreakdown from "@/components/repo-health/RepoHealthBreakdown";
import RepoHealthInsights from "@/components/repo-health/RepoHealthInsights";
import { GRADE_COLOR } from "@/components/repo-health/grade-tone";
import { BigHeart } from "@/components/repo-health/Heart";
import { WidgetMessage } from "@/components/dashboard/Widget";
import "@/components/dashboard/parts.css";
import "@/components/repo-health/repo-health.css";

// Lazy-load the recharts-backed chart so the charting bundle is only fetched
// when the explorer page is actually visited.
const RepoHealthRadar = dynamic(
  () => import("@/components/repo-health/RepoHealthRadar"),
  {
    ssr: false,
    loading: () => <div className="dash-wait h-[290px]" />,
  }
);

const WINDOWS = [7, 30, 90] as const;
const RANGE_KEY = "devtrack_health_range";

/** The chosen repository: its heart, filled to the score, and its grade. */
const HealthNow = memo(function HealthNow({
  health,
}: {
  health: RepoHealthScore;
}) {
  const t = useTranslations("repoHealth");
  const format = new Intl.NumberFormat(useLocale());
  const letter = gradeLetter(health.score);
  const label = t(`grades.${health.grade}`);
  const { prStatsSampled, prStatsIncomplete } = health.signals;

  return (
    <div
      className="health-now"
      style={{
        ["--tone" as string]: GRADE_COLOR[health.grade] ?? GRADE_COLOR.red,
      }}
    >
      <div
        className="health-big"
        role="img"
        aria-label={t("gauge.ariaLabel", {
          score: format.format(health.score),
          max: format.format(100),
        })}
      >
        <BigHeart key={health.repo} score={health.score} />
        <p aria-hidden="true">
          {format.format(health.score)}
          <small>{t("gauge.outOf", { max: format.format(100) })}</small>
        </p>
      </div>
      <div className="min-w-0">
        <h2 className="nd-h2">{health.repo.split("/")[1] ?? health.repo}</h2>
        <p className="mt-2 break-all">{health.repo}</p>
        <p className="health-grade">
          <b aria-hidden="true">{letter}</b>
          <span aria-hidden="true">{label}</span>
          <span className="sr-only">
            {t("detail.gradeAria", { letter, label })}
          </span>
        </p>
        <a
          href={`https://github.com/${health.repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="nd-line nd-chip !min-h-11"
          aria-label={t("detail.openOnGithub", { repo: health.repo })}
        >
          <ExternalLink className="h-5 w-5" aria-hidden="true" />
          {t("detail.github")}
        </a>
        {(prStatsSampled || prStatsIncomplete) && (
          <p className="nd-note mt-4">
            {prStatsIncomplete ? t("prStatsIncomplete") : t("prStatsSampled")}
          </p>
        )}
      </div>
    </div>
  );
});

/** What the score is made of, and what to do about it. */
const HealthMore = memo(function HealthMore({
  health,
}: {
  health: RepoHealthScore;
}) {
  const t = useTranslations("repoHealth");
  const radarData = useMemo(() => buildRadarData(health.signals), [health]);
  const insights = useMemo(() => generateInsights(health.signals), [health]);

  return (
    <div className="health-more dash-parts">
      <RepoHealthBreakdown signals={health.signals} />
      <RepoHealthInsights insights={insights} />
      <section aria-label={t("radar.ariaLabel")}>
        <h3 className="nd-h3">{t("radar.title")}</h3>
        <RepoHealthRadar data={radarData} grade={health.grade} />
        <p className="nd-note">{t("radar.description")}</p>
      </section>
    </div>
  );
});

type HealthSnapshot = {
  account: string | null;
  days: number;
  scores: RepoHealthScore[];
};

const EMPTY_SCORES: RepoHealthScore[] = [];

/** An error whose message is already translated for the reader. */
class ShownError extends Error {}

export default function RepoHealthExplorer() {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [snapshot, setSnapshot] = useState<HealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  // The saved window is read before the first request, so a saved 7 or 90
  // doesn't cost a 30-day request first.
  const [rangeReady, setRangeReady] = useState(false);
  // A failed load must not relabel the last successful account/window's data.
  const healthScores =
    snapshot?.account === selectedAccount && snapshot.days === days
      ? snapshot.scores
      : EMPTY_SCORES;
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  // Only the newest request may update the page, so a slow response for an
  // earlier window can't overwrite the scores for the window now selected.
  const latestRequest = useRef(0);
  // ?repo=owner/name (from the dashboard's health panel) picks the first
  // repository shown, when it is in the results.
  const preferredRepo = useRef<string | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  // Set by Refresh. Kept apart from the selection so a failed refresh leaves
  // the repository on screen as it was.
  const restartSelection = useRef(false);

  const fetchScores = useCallback(() => {
    const requestId = ++latestRequest.current;
    const isCurrent = () => requestId === latestRequest.current;
    setLoading(true);
    setError(null);

    const accountParam =
      selectedAccount != null
        ? `&accountId=${encodeURIComponent(selectedAccount)}`
        : "";

    fetch(`/api/metrics/repo-health?days=${days}${accountParam}`)
      .then(async (r) => {
        if (r.status === 429) {
          const body: unknown = await r.json().catch(() => null);
          const resetAt = parseGitHubRateLimit(body)?.resetAt;
          throw new ShownError(
            resetAt && resetAt.getTime() > Date.now()
              ? t("explorer.rateLimitedWithReset", {
                  time: resetAt.toLocaleTimeString(locale, {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })
              : t("explorer.rateLimited")
          );
        }
        if (!r.ok) throw new Error("repo health request failed");
        return r.json();
      })
      .then((d: { repos?: RepoHealthScore[]; error?: string }) => {
        if (d.error) throw new Error(d.error);
        if (!isCurrent()) return;
        const repos = (d.repos ?? []).sort((a, b) => b.score - a.score);
        const has = (name: string | null) =>
          name != null && repos.some(({ repo }) => repo === name);
        setSnapshot({ account: selectedAccount, days, scores: repos });
        // Refresh starts again from the top repository; otherwise keep the
        // selection if it is still in the results.
        const restart = restartSelection.current;
        restartSelection.current = false;
        setSelectedRepo((current) => {
          if (!restart && has(current)) return current;
          const preferred = preferredRepo.current;
          preferredRepo.current = null;
          return has(preferred) ? preferred : (repos[0]?.repo ?? null);
        });
      })
      .catch((err: unknown) => {
        // Server messages are English, so they are never shown: only our own
        // translated rate-limit message, or else the generic error.
        if (!isCurrent()) return;
        restartSelection.current = false;
        setError(
          err instanceof ShownError ? err.message : t("explorer.loadError")
        );
      })
      .finally(() => {
        if (isCurrent()) setLoading(false);
      });
  }, [days, locale, selectedAccount, t]);

  useEffect(() => {
    const saved = localStorage.getItem(RANGE_KEY);
    if (saved && ["7", "30", "90"].includes(saved)) setDays(Number(saved));
    preferredRepo.current = new URLSearchParams(window.location.search).get(
      "repo"
    );
    setRangeReady(true);
  }, []);

  useEffect(() => {
    if (rangeReady) localStorage.setItem(RANGE_KEY, String(days));
  }, [days, rangeReady]);

  useEffect(() => {
    if (rangeReady) fetchScores();
  }, [fetchScores, rangeReady]);

  const selectedHealth = useMemo(
    () => healthScores.find((h) => h.repo === selectedRepo) ?? null,
    [healthScores, selectedRepo]
  );

  const selectRepo = useCallback((repo: string) => {
    setSelectedRepo(repo);
    // On one column the heart sits above the list, so bring it back.
    const detail = detailRef.current;
    if (detail && window.matchMedia?.("(max-width: 1023px)").matches) {
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      detail.scrollIntoView?.({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      });
    }
  }, []);

  const hasScores = healthScores.length > 0;
  const showSkeleton = loading && !hasScores;

  return (
    <>
      <PageHeader
        title={t("explorer.title")}
        actions={
          <>
            <span className="nd-line nd-chip dash-select !min-h-11">
              <select
                id="health-days-select"
                value={days}
                onChange={(e) => {
                  setDays(Number(e.target.value));
                  setSelectedRepo(null);
                }}
                aria-label={t("explorer.analysisWindow")}
              >
                {WINDOWS.map((w) => (
                  <option key={w} value={w}>
                    {t(`explorer.windowOptions.${w}`)}
                  </option>
                ))}
              </select>
            </span>
            <button
              type="button"
              onClick={() => {
                restartSelection.current = true;
                fetchScores();
              }}
              disabled={loading}
              className="nd-line nd-chip !min-h-11"
              aria-label={t("explorer.refreshAria")}
            >
              <RefreshCw
                className={`h-5 w-5 ${loading ? "motion-safe:animate-spin" : ""}`}
                aria-hidden="true"
              />
              {t("explorer.refresh")}
            </button>
          </>
        }
      />

      <div className="health-page">
        {error && (
          <div role="alert" className="col-span-full">
            <WidgetMessage
              error
              action={
                <button
                  type="button"
                  onClick={fetchScores}
                  className="nd-line nd-chip"
                >
                  {t("explorer.tryAgain")}
                </button>
              }
            >
              {error}
            </WidgetMessage>
          </div>
        )}

        {!showSkeleton && !hasScores && !error && (
          <div className="health-now col-span-full">
            <div className="health-big">
              <BigHeart score={0} />
            </div>
            <WidgetMessage>{t("explorer.noRepos")}</WidgetMessage>
          </div>
        )}

        {(showSkeleton || hasScores) && (
          <>
            <section
              ref={detailRef}
              aria-label={t("explorer.detailAria")}
              aria-busy={loading}
              className="min-w-0"
            >
              {selectedHealth ? (
                <HealthNow health={selectedHealth} />
              ) : (
                <div className="health-now" aria-hidden="true">
                  <div className="health-big">
                    <BigHeart score={0} />
                  </div>
                  <div className="dash-wait h-40" />
                </div>
              )}
            </section>
            <aside aria-label={t("explorer.repoListAria")} className="min-w-0">
              <h2 className="nd-h3 mb-4">
                {t("explorer.repositories")}
                {hasScores && (
                  <span className="ml-3 text-[var(--nav-c)]">
                    {new Intl.NumberFormat(locale).format(healthScores.length)}
                  </span>
                )}
              </h2>
              {showSkeleton ? (
                <div className="dash-wait h-80" aria-hidden="true" />
              ) : (
                <ul className="health-list">
                  {healthScores.map((h) => (
                    <li key={h.repo}>
                      <RepoHealthCard
                        health={h}
                        isSelected={selectedRepo === h.repo}
                        onClick={() => selectRepo(h.repo)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </aside>
            {selectedHealth ? (
              <HealthMore health={selectedHealth} />
            ) : (
              <div className="health-more dash-wait h-96" aria-hidden="true" />
            )}
          </>
        )}
      </div>
    </>
  );
}
