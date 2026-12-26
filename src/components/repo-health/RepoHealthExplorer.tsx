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
import { formatDate } from "@/lib/date-utils";
import RepoHealthCard from "@/components/repo-health/RepoHealthCard";
import RepoHealthBreakdown from "@/components/repo-health/RepoHealthBreakdown";
import RepoHealthInsights from "@/components/repo-health/RepoHealthInsights";
import { GRADE_TEXT } from "@/components/repo-health/grade-tone";
import { hudLabelClass } from "@/components/ui/arcade";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// Lazy-load recharts-backed components so the charting bundle is only fetched
// when the explorer page is actually visited.
const RepoHealthGauge = dynamic(
  () => import("@/components/repo-health/RepoHealthGauge"),
  {
    ssr: false,
    loading: () => (
      <div className="aspect-[160/92] w-full max-w-[200px] animate-pulse bg-[var(--card-muted)]" />
    ),
  }
);

const RepoHealthRadar = dynamic(
  () => import("@/components/repo-health/RepoHealthRadar"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[230px] w-full animate-pulse bg-[var(--card-muted)]" />
    ),
  }
);

const WINDOWS = [7, 30, 90] as const;
const RANGE_KEY = "devtrack_health_range";

const actionClass =
  "inline-flex items-center gap-1.5 border-2 border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm text-[var(--card-foreground)] transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50";

// ---------------------------------------------------------------------------
// Detail panel
// ---------------------------------------------------------------------------

interface DetailPanelProps {
  health: RepoHealthScore;
}

const DetailPanel = memo(function DetailPanel({ health }: DetailPanelProps) {
  const t = useTranslations("repoHealth");
  const letter = gradeLetter(health.score);
  const label = t(`grades.${health.grade}`);
  const shortName = health.repo.split("/")[1] ?? health.repo;
  const radarData = useMemo(() => buildRadarData(health.signals), [health]);
  const insights = useMemo(() => generateInsights(health.signals), [health]);
  const colorClass = GRADE_TEXT[health.grade] ?? GRADE_TEXT.red;
  const { prStatsSampled, prStatsIncomplete } = health.signals;

  return (
    <div className="space-y-5">
      {/* ── Header: repo name + GitHub link ────────────────────────── */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold leading-tight text-[var(--foreground)]">
            {shortName}
          </h2>
          <p className="mt-0.5 break-all text-xs text-[var(--muted-foreground)]">
            {health.repo}
          </p>
        </div>
        <a
          href={`https://github.com/${health.repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(actionClass, "shrink-0 px-2.5 text-xs")}
          aria-label={t("detail.openOnGithub", { repo: health.repo })}
        >
          <ExternalLink size={12} aria-hidden="true" />
          {t("detail.github")}
        </a>
      </div>

      {/* ── Score: gauge + grade ────────────────────────────────────── */}
      <div className="px-frame bg-[var(--card)] p-4">
        <div className="grid grid-cols-2 items-center gap-4">
          <div className="flex justify-center">
            <RepoHealthGauge score={health.score} grade={health.grade} />
          </div>
          <div className="text-center">
            <p
              className={cn(
                "font-pixel text-4xl leading-none sm:text-5xl",
                colorClass
              )}
            >
              <span aria-hidden="true">{letter}</span>
              <span className="sr-only">
                {t("detail.gradeAria", { letter, label })}
              </span>
            </p>
            <p
              className={cn(
                "mt-3 text-xs font-semibold uppercase tracking-wide",
                colorClass
              )}
              aria-hidden="true"
            >
              {label}
            </p>
          </div>
        </div>
        {(prStatsSampled || prStatsIncomplete) && (
          <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted-foreground)]">
            {prStatsIncomplete ? t("prStatsIncomplete") : t("prStatsSampled")}
          </p>
        )}
      </div>

      {/* ── Radar chart ─────────────────────────────────────────────── */}
      <section
        className="px-frame bg-[var(--card)] p-4"
        aria-label={t("radar.ariaLabel")}
      >
        <h3 className={hudLabelClass}>{t("radar.title")}</h3>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          {t("radar.description")}
        </p>
        <RepoHealthRadar data={radarData} grade={health.grade} />
      </section>

      {/* ── Score breakdown ─────────────────────────────────────────── */}
      <div className="px-frame bg-[var(--card)] p-4">
        <RepoHealthBreakdown signals={health.signals} />
      </div>

      {/* ── Recommendations ─────────────────────────────────────────── */}
      <div className="px-frame bg-[var(--card)] p-4">
        <RepoHealthInsights insights={insights} />
      </div>
    </div>
  );
});

// ---------------------------------------------------------------------------
// Skeletons
// ---------------------------------------------------------------------------

function CardSkeleton() {
  return (
    <div className="animate-pulse border-2 border-[var(--border)] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="h-4 w-32 bg-[var(--card-muted)]" />
        <div className="h-5 w-8 bg-[var(--card-muted)]" />
      </div>
      <div className="mt-1.5 flex justify-between">
        <div className="h-3 w-20 bg-[var(--card-muted)]" />
        <div className="h-3 w-12 bg-[var(--card-muted)]" />
      </div>
      <div className="mt-2 h-1 bg-[var(--card-muted)]" />
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="h-10 w-48 animate-pulse bg-[var(--card-muted)]" />
      <div className="h-36 animate-pulse bg-[var(--card-muted)]" />
      <div className="h-[290px] animate-pulse bg-[var(--card-muted)]" />
      <div className="h-64 animate-pulse bg-[var(--card-muted)]" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main explorer
// ---------------------------------------------------------------------------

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
                  time: formatDate(resetAt, locale, {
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
    // On one column the details sit under the list, so bring them up.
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
        description={t("explorer.description")}
        actions={
          <>
            <label htmlFor="health-days-select" className="sr-only">
              {t("explorer.analysisWindow")}
            </label>
            <select
              id="health-days-select"
              value={days}
              onChange={(e) => {
                setDays(Number(e.target.value));
                setSelectedRepo(null);
              }}
              className={cn(nativeSelectClass, "border-2 px-3 py-1.5 text-sm")}
              aria-label={t("explorer.analysisWindow")}
            >
              {WINDOWS.map((w) => (
                <option key={w} value={w}>
                  {t(`explorer.windowOptions.${w}`)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                restartSelection.current = true;
                fetchScores();
              }}
              disabled={loading}
              className={actionClass}
              aria-label={t("explorer.refreshAria")}
            >
              <RefreshCw
                size={14}
                className={loading ? "animate-spin" : ""}
                aria-hidden="true"
              />
              {t("explorer.refresh")}
            </button>
          </>
        }
      />

      {/* ── Error state ─────────────────────────────────────────────── */}
      {error && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 border-2 border-destructive/40 bg-destructive/10 p-4"
        >
          <p className="text-sm text-[var(--destructive)]">{error}</p>
          <button
            type="button"
            onClick={fetchScores}
            className={cn(actionClass, "border-destructive/40 text-xs")}
          >
            {t("explorer.tryAgain")}
          </button>
        </div>
      )}

      {/* ── Empty state ─────────────────────────────────────────────── */}
      {!showSkeleton && !hasScores && !error && (
        <div className="px-frame bg-[var(--card)] px-6 py-10 text-center">
          <p className="text-sm text-[var(--muted-foreground)]">
            {t("explorer.noRepos")}
          </p>
        </div>
      )}

      {/* ── Two-column layout ────────────────────────────────────────── */}
      {(showSkeleton || hasScores) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside aria-label={t("explorer.repoListAria")} className="min-w-0">
            <h2 className={`mb-3 ${hudLabelClass}`}>
              {t("explorer.repositories")}
              {hasScores && (
                <span className="ml-1.5 text-[var(--card-foreground)]">
                  {new Intl.NumberFormat(locale).format(healthScores.length)}
                </span>
              )}
            </h2>
            <div className="space-y-2">
              {showSkeleton
                ? Array.from({ length: 5 }, (_, i) => <CardSkeleton key={i} />)
                : healthScores.map((h) => (
                    <RepoHealthCard
                      key={h.repo}
                      health={h}
                      isSelected={selectedRepo === h.repo}
                      onClick={() => selectRepo(h.repo)}
                    />
                  ))}
            </div>
          </aside>

          <section
            ref={detailRef}
            aria-label={t("explorer.detailAria")}
            aria-busy={loading}
            className="min-w-0 scroll-mt-20"
          >
            {selectedHealth ? (
              <DetailPanel health={selectedHealth} />
            ) : (
              <DetailSkeleton />
            )}
          </section>
        </div>
      )}
    </>
  );
}
