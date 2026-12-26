"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { formatDate } from "@/lib/date-utils";
import { parseGitHubRateLimit } from "@/lib/github-rate-limit-client";
import { SkeletonBlock } from "./WidgetSkeleton";

interface CIAnalyticsData {
  successRate: number;
  averageDurationMinutes: number;
  flakiestWorkflow: string | null;
  totalRuns: number;
  reposChecked: number;
}

export default function CIAnalytics() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("pullRequests");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const oneDecimal = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  });
  const formatWithUnit = (value: unknown, unit: string) => {
    const n = typeof value === "string" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) return "—";
    return `${oneDecimal.format(Math.round(n * 10) / 10)}${unit}`;
  };
  const formatCount = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value)
      ? numberFormat.format(value)
      : "—";
  const [data, setData] = useState<CIAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rateLimitResetTime, setRateLimitResetTime] = useState<Date | null>(
    null
  );
  const [isRateLimited, setIsRateLimited] = useState(false);

  useEffect(() => {
    if (!rateLimitResetTime) return;
    const msUntilReset = rateLimitResetTime.getTime() - Date.now();
    if (msUntilReset <= 0) {
      setIsRateLimited(false);
      setRateLimitResetTime(null);
      return;
    }
    const timer = setTimeout(() => {
      setIsRateLimited(false);
      setRateLimitResetTime(null);
      setError(null);
    }, msUntilReset);
    return () => clearTimeout(timer);
  }, [rateLimitResetTime]);

  const fetchCIAnalytics = useCallback(() => {
    if (isRateLimited) return;
    setLoading(true);
    setError(null);
    let rateLimited = false;

    const accountParam =
      selectedAccount !== null
        ? `?accountId=${encodeURIComponent(selectedAccount)}`
        : "";

    fetch(`/api/metrics/ci${accountParam}`)
      .then(async (res) => {
        if (res.status === 429) {
          rateLimited = true;
          const body: unknown = await res.json().catch(() => null);
          const resetDate = parseGitHubRateLimit(body)?.resetAt;
          // The card loads again when the countdown ends, so counting down to
          // a time already past (a clock running ahead) would ask in a loop.
          if (resetDate && resetDate.getTime() > Date.now()) {
            const resetTimeStr = formatDate(resetDate, locale, {
              hour: "2-digit",
              minute: "2-digit",
            });
            setRateLimitResetTime(resetDate);
            setIsRateLimited(true);
            throw new Error(
              t("ciAnalytics.rateLimitedWithReset", { time: resetTimeStr })
            );
          }
          throw new Error(t("ciAnalytics.rateLimited"));
        }
        if (!res.ok) throw new Error("API error");
        return res.json();
      })
      .then((payload: CIAnalyticsData) => {
        setData(payload);
        setIsRateLimited(false);
        setRateLimitResetTime(null);
      })
      .catch((err: Error) => {
        setError(rateLimited ? err.message : t("ciAnalytics.loadError"));
      })
      .finally(() => setLoading(false));
  }, [selectedAccount, isRateLimited, locale, t]);

  useEffect(() => {
    fetchCIAnalytics();
  }, [fetchCIAnalytics]);

  const stats = data
    ? [
        {
          label: t("ciAnalytics.tiles.successRate"),
          value: formatWithUnit(data.successRate, "%"),
          color: "#34d399",
        },
        {
          label: t("ciAnalytics.tiles.avgDuration"),
          value: formatWithUnit(data.averageDurationMinutes, "m"),
          color: "#6ba8ff",
        },
        {
          label: t("ciAnalytics.tiles.runs"),
          value: formatCount(data.totalRuns),
          color: "#fb923c",
        },
        {
          label: t("ciAnalytics.tiles.reposChecked"),
          value: formatCount(data.reposChecked),
          color: "#c77dff",
        },
      ]
    : [];

  const refreshLabel = isRateLimited
    ? rateLimitResetTime
      ? t("ciAnalytics.retryAt", {
          time: formatDate(rateLimitResetTime, locale, {
            hour: "2-digit",
            minute: "2-digit",
          }),
        })
      : t("ciAnalytics.rateLimitedLabel")
    : t("ciAnalytics.refresh");

  const hasNoCIData = !!data && data.totalRuns === 0;

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("ciAnalytics.title")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            GitHub Actions health across your top repositories
          </p>
        </div>
        <button
          type="button"
          onClick={fetchCIAnalytics}
          disabled={isRateLimited || loading}
          title={
            isRateLimited
              ? t("ciAnalytics.rateLimitedTitle")
              : t("ciAnalytics.refreshTitle")
          }
          className="inline-flex items-center gap-1.5 border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] transition-[background-color,opacity,transform] hover:bg-[var(--control)] disabled:cursor-not-allowed disabled:opacity-50 hover:opacity-90 active:scale-95"
        >
          {loading ? (
            <svg
              className="animate-spin h-3 w-3 text-[var(--muted-foreground)]"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              ></circle>
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              ></path>
            </svg>
          ) : null}
          <span>{refreshLabel}</span>
        </button>
      </div>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <span className="sr-only">{t("ciAnalytics.loading")}</span>
          {[1, 2, 3, 4].map((item) => (
            <SkeletonBlock key={item} className="h-24" />
          ))}
        </div>
      ) : error ? (
        <div
          className={`rounded-lg border p-4 text-sm ${
            isRateLimited
              ? "border-[var(--border)] bg-[var(--control)] text-[var(--warning)]"
              : "border-destructive/20 bg-destructive/10 text-[var(--destructive)]"
          }`}
        >
          <p>{error}</p>
          {!isRateLimited && (
            <button
              type="button"
              onClick={fetchCIAnalytics}
              className="mt-3 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--destructive)] transition-colors hover:bg-destructive/10"
            >
              {t("errors.tryAgain")}
            </button>
          )}
        </div>
      ) : hasNoCIData ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="mb-3 text-4xl">⚙️</div>

          <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
            {t("ciAnalytics.emptyTitle")}
          </h3>

          <p className="mt-2 max-w-sm text-sm text-[var(--muted-foreground)]">
            {t("ciAnalytics.emptyText")}
          </p>

          <a
            href="https://docs.github.com/actions"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--control)]"
          >
            {t("ciAnalytics.learnActions")}
          </a>
        </div>
      ) : data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 stagger-children">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="stat-cell min-w-0 p-4 text-center animate-fade-in-up"
                style={{ "--stat-c": stat.color } as CSSProperties}
              >
                <div className="stat-value text-2xl">{stat.value}</div>
                <div className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>

          <div className="stat-cell p-4 [--stat-c:#f2c14e]">
            <p className="text-sm font-medium text-[var(--card-foreground)]">
              {t("ciAnalytics.flakiestWorkflow")}
            </p>
            <p
              className="mt-1 truncate text-sm text-[var(--muted-foreground)]"
              title={data.flakiestWorkflow ?? undefined}
            >
              {data.flakiestWorkflow ?? t("ciAnalytics.noFailingWorkflows")}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
