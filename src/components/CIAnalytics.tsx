"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { parseGitHubRateLimit } from "@/lib/github-rate-limit-client";
import Facts, { type Fact } from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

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
            const resetTimeStr = resetDate.toLocaleTimeString(locale, {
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

  const stats: Fact[] = data
    ? [
        {
          label: t("ciAnalytics.tiles.successRate"),
          value: formatWithUnit(data.successRate, "%"),
          color: "var(--c-green)",
        },
        {
          label: t("ciAnalytics.tiles.avgDuration"),
          value: formatWithUnit(data.averageDurationMinutes, "m"),
        },
        {
          label: t("ciAnalytics.tiles.runs"),
          value: formatCount(data.totalRuns),
        },
        {
          label: t("ciAnalytics.tiles.reposChecked"),
          value: formatCount(data.reposChecked),
        },
        {
          label: t("ciAnalytics.flakiestWorkflow"),
          value: data.flakiestWorkflow ?? t("ciAnalytics.noFailingWorkflows"),
          color: data.flakiestWorkflow ? "var(--c-orange)" : undefined,
        },
      ]
    : [];

  const refreshLabel = isRateLimited
    ? rateLimitResetTime
      ? t("ciAnalytics.retryAt", {
          time: rateLimitResetTime.toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          }),
        })
      : t("ciAnalytics.rateLimitedLabel")
    : t("ciAnalytics.refresh");

  const hasNoCIData = !!data && data.totalRuns === 0;

  return (
    <Widget
      title={t("ciAnalytics.title")}
      tone="var(--c-green)"
      controls={
        <button
          type="button"
          onClick={fetchCIAnalytics}
          disabled={isRateLimited || loading}
          title={
            isRateLimited
              ? t("ciAnalytics.rateLimitedTitle")
              : t("ciAnalytics.refreshTitle")
          }
          className="nd-line nd-chip disabled:opacity-60"
          style={{ ["--line" as string]: "var(--c-green)" }}
        >
          <RefreshCw
            className={`h-5 w-5 ${loading ? "motion-safe:animate-spin" : ""}`}
            aria-hidden="true"
          />
          {refreshLabel}
        </button>
      }
    >
      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("ciAnalytics.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-28" />
        </div>
      ) : error ? (
        <WidgetMessage
          error={!isRateLimited}
          action={
            !isRateLimited && (
              <button
                type="button"
                onClick={fetchCIAnalytics}
                className="nd-line nd-chip"
              >
                {t("errors.tryAgain")}
              </button>
            )
          }
        >
          {error}
        </WidgetMessage>
      ) : hasNoCIData ? (
        <WidgetMessage
          action={
            <a
              href="https://docs.github.com/actions"
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn nd-btn-alt"
              style={{ ["--line" as string]: "var(--c-green)" }}
            >
              {t("ciAnalytics.learnActions")}
            </a>
          }
        >
          <h3 className="nd-h3">{t("ciAnalytics.emptyTitle")}</h3>
          <p className="mt-2">{t("ciAnalytics.emptyText")}</p>
        </WidgetMessage>
      ) : data ? (
        <Facts facts={stats} />
      ) : null}
    </Widget>
  );
}
