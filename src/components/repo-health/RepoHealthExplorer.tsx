"use client";

import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import dynamic from "next/dynamic";
import Link from "@/components/Link";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import type { RepoHealthScore } from "@/types/repo-health";
import {
  buildBreakdown,
  buildRadarData,
  generateInsights,
  gradeLetter,
} from "@/lib/repo-health-insights";
import RepoHealthCard from "@/components/repo-health/RepoHealthCard";
import RepoHealthBreakdown from "@/components/repo-health/RepoHealthBreakdown";
import RepoHealthInsights from "@/components/repo-health/RepoHealthInsights";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// Lazy-load recharts-backed components so the charting bundle is only fetched
// when the explorer page is actually visited.
const RepoHealthGauge = dynamic(
  () => import("@/components/repo-health/RepoHealthGauge"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[110px] w-full max-w-[200px] items-center justify-center">
        <div className="h-20 w-32 animate-pulse rounded-t-full bg-[var(--border)]" />
      </div>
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

// ---------------------------------------------------------------------------
// Grade styling
// ---------------------------------------------------------------------------

const GRADE_COLOR: Record<string, string> = {
  green: "text-[var(--accent)]",
  yellow: "text-[#ca8a04]",
  red: "text-[var(--destructive)]",
};

const GRADE_BG: Record<string, string> = {
  green: "border-accent/30 bg-accent/8",
  yellow: "border-[#ca8a04]/30 bg-[#ca8a04]/8",
  red: "border-destructive/30 bg-destructive/8",
};

// ---------------------------------------------------------------------------
// Detail panel
// ---------------------------------------------------------------------------

interface DetailPanelProps {
  health: RepoHealthScore;
}

const DetailPanel = memo(function DetailPanel({ health }: DetailPanelProps) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const letter = gradeLetter(health.score);
  const label = t(`grades.${health.grade}`);
  const shortName = health.repo.split("/")[1] ?? health.repo;
  const radarData = useMemo(() => buildRadarData(health.signals), [health]);
  const breakdown = useMemo(() => buildBreakdown(health.signals), [health]);
  const insights = useMemo(() => generateInsights(health.signals), [health]);
  const colorClass = GRADE_COLOR[health.grade] ?? GRADE_COLOR.red;
  const bgClass = GRADE_BG[health.grade] ?? GRADE_BG.red;
  const formattedScore = new Intl.NumberFormat(locale).format(health.score);
  const formattedMax = new Intl.NumberFormat(locale).format(100);

  return (
    <div className="space-y-5">
      {/* ── Header: repo name + GitHub link ────────────────────────── */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--card-foreground)]">
            {shortName}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            {health.repo}
          </p>
        </div>
        <a
          href={`https://github.com/${health.repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 border-2 border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] transition hover:border-accent/50 hover:text-[var(--card-foreground)]"
          aria-label={t("detail.openOnGithub", { repo: health.repo })}
        >
          <ExternalLink size={12} aria-hidden="true" />
          {t("detail.github")}
        </a>
      </div>

      {/* ── Gauge + Grade card ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">
        {/* Gauge */}
        <div className="flex items-center justify-center border-2 border-[var(--border)] bg-[var(--card)] p-4">
          <RepoHealthGauge score={health.score} grade={health.grade} />
        </div>

        {/* Grade card */}
        <div
          className={`flex flex-col items-center justify-center border-2 p-4 ${bgClass}`}
          aria-label={t("detail.gradeAria", { letter, label })}
        >
          <span
            className={`text-5xl font-extrabold leading-none ${colorClass}`}
            aria-hidden="true"
          >
            {letter}
          </span>
          <span
            className={`mt-2 text-xs font-semibold uppercase tracking-wide ${colorClass}`}
          >
            {label}
          </span>
          <span className="mt-1 text-xs text-[var(--muted-foreground)]">
            {t("detail.scoreLabel", {
              score: formattedScore,
              max: formattedMax,
            })}
          </span>
          <span
            className={`mt-2 inline-block border border-current px-2 py-0.5 text-[10px] font-medium capitalize ${colorClass}`}
          >
            {label}
          </span>
        </div>
      </div>

      {/* ── Radar chart ─────────────────────────────────────────────── */}
      <div
        className="px-frame bg-[var(--card)] p-4"
        aria-label={t("radar.ariaLabel")}
      >
        <h3 className="mb-2 text-sm font-semibold text-[var(--card-foreground)]">
          {t("radar.title")}
        </h3>
        <p className="mb-3 text-xs text-[var(--muted-foreground)]">
          {t("radar.description")}
        </p>
        <RepoHealthRadar data={radarData} grade={health.grade} />
      </div>

      {/* ── Score breakdown ─────────────────────────────────────────── */}
      <div className="px-frame bg-[var(--card)] p-4">
        <RepoHealthBreakdown rows={breakdown} />
      </div>

      {/* ── Recommendations ─────────────────────────────────────────── */}
      <div className="px-frame bg-[var(--card)] p-4">
        <RepoHealthInsights insights={insights} />
      </div>
    </div>
  );
});

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

function CardSkeleton() {
  return (
    <div className="border-2 border-[var(--border)] p-3 animate-pulse">
      <div className="flex items-center justify-between gap-2">
        <div className="h-4 w-32 bg-[var(--card-muted)]" />
        <div className="h-5 w-8 border-2 border-[var(--border)] bg-[var(--card-muted)]" />
      </div>
      <div className="mt-1 flex justify-between">
        <div className="h-3 w-20 bg-[var(--card-muted)]" />
        <div className="h-3 w-12 bg-[var(--card-muted)]" />
      </div>
      <div className="mt-2 h-1 bg-[var(--card-muted)]" />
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

export default function RepoHealthExplorer() {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [snapshot, setSnapshot] = useState<HealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  // A failed load must not relabel the last successful account/window's data.
  const healthScores =
    snapshot?.account === selectedAccount && snapshot.days === days
      ? snapshot.scores
      : EMPTY_SCORES;
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  // Only the newest request may update the page, so a slow response for an
  // earlier window can't overwrite the scores for the window now selected.
  const latestRequest = useRef(0);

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
      .then((r) => {
        if (!r.ok) throw new Error("repo health request failed");
        return r.json();
      })
      .then((d: { repos?: RepoHealthScore[]; error?: string }) => {
        if (d.error) throw new Error(d.error);
        if (!isCurrent()) return;
        const repos = (d.repos ?? []).sort((a, b) => b.score - a.score);
        setSnapshot({ account: selectedAccount, days, scores: repos });
        // Keep the selection only if it exists in the latest results.
        setSelectedRepo((current) =>
          current && repos.some(({ repo }) => repo === current)
            ? current
            : (repos[0]?.repo ?? null)
        );
      })
      .catch(() => {
        // The message from a failed request is English, so it is never shown.
        if (isCurrent()) setError(t("explorer.loadError"));
      })
      .finally(() => {
        if (isCurrent()) setLoading(false);
      });
  }, [days, selectedAccount, t]);

  // Persist selected days range across sessions
  useEffect(() => {
    const saved = localStorage.getItem("devtrack_health_range");
    if (saved && ["7", "30", "90"].includes(saved)) {
      setDays(Number(saved));
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("devtrack_health_range", String(days));
  }, [days]);

  useEffect(() => {
    fetchScores();
  }, [fetchScores]);

  const selectedHealth = useMemo(
    () => healthScores.find((h) => h.repo === selectedRepo) ?? null,
    [healthScores, selectedRepo]
  );

  return (
    <div className="mx-auto min-h-screen max-w-[1400px] bg-[var(--background)] px-4 py-8 text-[var(--foreground)] sm:px-6 lg:px-8">
      {/* ── Page header ─────────────────────────────────────────────── */}
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 border-2 border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-foreground)] transition hover:text-[var(--card-foreground)] hover:border-accent/40"
            aria-label={t("explorer.backToDashboard")}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {t("explorer.dashboard")}
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-[var(--foreground)]">
              {t("explorer.title")}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
              {t("explorer.description")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            <option value={7}>{t("explorer.windowOptions.7")}</option>
            <option value={30}>{t("explorer.windowOptions.30")}</option>
            <option value={90}>{t("explorer.windowOptions.90")}</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setSelectedRepo(null);
              fetchScores();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border-2 border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-foreground)] transition hover:text-[var(--card-foreground)] disabled:opacity-50"
            aria-label={t("explorer.refreshAria")}
          >
            <RefreshCw
              size={14}
              className={loading ? "animate-spin" : ""}
              aria-hidden="true"
            />
            {t("explorer.refresh")}
          </button>
        </div>
      </div>

      {/* ── Error state ─────────────────────────────────────────────── */}
      {error && (
        <div className="mb-6 border-2 border-destructive/20 bg-destructive/10 p-4">
          <p className="text-sm text-[var(--destructive)]">{error}</p>
          <button
            type="button"
            onClick={fetchScores}
            className="mt-2 text-xs text-[var(--destructive)] underline-offset-2 hover:underline"
          >
            {t("explorer.tryAgain")}
          </button>
        </div>
      )}

      {/* ── Two-column layout ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_1fr]">
        {/* ── Left panel: repo list ──────────────────────────────────── */}
        <aside aria-label={t("explorer.repoListAria")} className="space-y-2">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
            {t("explorer.repositories")}
            {!loading && healthScores.length > 0 && (
              <span className="ml-1 text-[var(--card-foreground)]">
                ({new Intl.NumberFormat(locale).format(healthScores.length)})
              </span>
            )}
          </p>

          {loading ? (
            Array.from({ length: 5 }, (_, i) => <CardSkeleton key={i} />)
          ) : healthScores.length === 0 && !error ? (
            <div className="border-2 border-[var(--border)] p-6 text-center">
              <p className="text-sm text-[var(--muted-foreground)]">
                {t("explorer.noRepos")}
              </p>
            </div>
          ) : (
            healthScores.map((h) => (
              <RepoHealthCard
                key={h.repo}
                health={h}
                isSelected={selectedRepo === h.repo}
                onClick={() => setSelectedRepo(h.repo)}
              />
            ))
          )}
        </aside>

        {/* ── Right panel: detail view ───────────────────────────────── */}
        <main aria-label={t("explorer.detailAria")}>
          {loading ? (
            <div className="space-y-4">
              <div className="h-8 w-48 animate-pulse bg-[var(--card-muted)]" />
              <div className="grid grid-cols-2 gap-3">
                <div className="h-36 animate-pulse bg-[var(--card-muted)]" />
                <div className="h-36 animate-pulse bg-[var(--card-muted)]" />
              </div>
              <div className="h-[230px] animate-pulse bg-[var(--card-muted)]" />
              <div className="h-48 animate-pulse bg-[var(--card-muted)]" />
              <div className="h-40 animate-pulse bg-[var(--card-muted)]" />
            </div>
          ) : selectedHealth ? (
            <DetailPanel health={selectedHealth} />
          ) : (
            <div className="flex h-64 flex-col items-center justify-center border-2 border-[var(--border)] bg-[var(--card)] p-8 text-center">
              <div className="mb-3 text-3xl" aria-hidden="true">
                📊
              </div>
              <h2 className="text-sm font-semibold text-[var(--card-foreground)]">
                {t("explorer.selectPromptTitle")}
              </h2>
              <p className="mt-1 max-w-xs text-xs text-[var(--muted-foreground)]">
                {t("explorer.selectPromptDesc")}
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
