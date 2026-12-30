"use client";

import React, { useState, useEffect, useRef } from "react";
import { useFormatter, useTranslations } from "next-intl";
import DOMPurify from "dompurify";
import { Sparkles } from "lucide-react";
import { useAccount } from "@/components/AccountContext";

interface Insight {
  id: string;
  type: string;
  title: string;
  description: string;
  severity: "positive" | "neutral" | "warning";
  params?: Record<string, string | number>;
}

interface AIData {
  insights: Insight[];
  trend: {
    direction: "up" | "down";
    percentage: number;
    fromZero?: boolean;
    noData?: boolean;
  };
  aiSummary: string | null;
  generatedAt: string;
}

const severityClasses: Record<Insight["severity"], string> = {
  positive: "bg-success/10 border-success/30 text-[var(--success)]",
  neutral: "bg-accent/10 border-accent/30 text-[var(--accent-foreground)]",
  warning: "bg-destructive/10 border-destructive/30 text-[var(--destructive)]",
};

const severityIcon: Record<Insight["severity"], string> = {
  positive: "✦",
  neutral: "◈",
  warning: "⚠",
};

function SkeletonCard() {
  const t = useTranslations("aiMentorWidget");
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="px-frame bg-[var(--card)] p-6 animate-pulse"
    >
      <span className="sr-only">{t("loading")}</span>
      <div className="flex items-center justify-between mb-4">
        <div className="space-y-2">
          <div className="h-4 w-24 rounded bg-[var(--card-muted)]" />
          <div className="h-3 w-40 rounded bg-[var(--card-muted)]" />
        </div>
        <div className="h-3 w-16 rounded bg-[var(--card-muted)]" />
      </div>
      <div className="rounded-lg h-20 bg-[var(--card-muted)] mb-4" />
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          aria-hidden="true"
          className="rounded-lg h-14 bg-[var(--card-muted)] mb-2"
        />
      ))}
    </div>
  );
}

function InsightCard({ insight }: { insight: Insight }) {
  const t = useTranslations("aiMentorWidget.insights");
  // Payloads cached before params existed, and unknown ids, keep the server's English text.
  const translated =
    insight.params !== undefined && t.has(`${insight.id}.title`);
  const title = translated
    ? t(`${insight.id}.title`, insight.params)
    : insight.title;
  const description = translated
    ? t(`${insight.id}.description`, insight.params)
    : insight.description;
  return (
    <div
      className={`rounded-lg border px-4 py-3 text-sm ${severityClasses[insight.severity]}`}
    >
      <p className="font-medium">
        <span aria-hidden="true" className="mr-1.5">
          {severityIcon[insight.severity]}
        </span>
        {title}
      </p>
      <p className="mt-1 text-xs opacity-80 leading-relaxed">{description}</p>
    </div>
  );
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof Error ||
      (typeof DOMException !== "undefined" && err instanceof DOMException)) &&
    err.name === "AbortError"
  );
}

export function AIMentorWidget() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("aiMentorWidget");
  const format = useFormatter();
  const [data, setData] = useState<AIData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (retryAt === null) return;

    const update = () => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setRetrySeconds(seconds);
      if (seconds === 0) setRetryAt(null);
    };

    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    inFlight.current = true;
    setRetryAt(null);
    setRetrySeconds(0);
    setLoading(true);
    setError(false);
    setData(null);

    const params = new URLSearchParams({ type: "weekly_summary" });
    if (selectedAccount) {
      params.set("accountId", selectedAccount);
    }
    // Streak and daily commit counts are bucketed on the server, so it needs
    // to know which clock to read them on.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone) {
      params.set("timezone", timeZone);
    }

    fetch(`/api/ai-insights?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) {
          if (r.status === 429 && !cancelled && !controller.signal.aborted) {
            const header = r.headers?.get("Retry-After");
            const numeric =
              header && /^\d+$/.test(header) ? Number(header) : NaN;
            const parsed = header ? Date.parse(header) : NaN;
            const until = Number.isFinite(numeric)
              ? Date.now() + numeric * 1000
              : Number.isFinite(parsed)
                ? parsed
                : Date.now() + 60_000;
            const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
            setRetryAt(until);
            setRetrySeconds(seconds);
          }
          throw new Error("API error");
        }
        return r.json();
      })
      .then((json: { data: AIData }) => {
        if (!cancelled && !controller.signal.aborted) {
          setData(json.data);
        }
      })
      .catch((err: unknown) => {
        if (cancelled || controller.signal.aborted || isAbortError(err)) {
          return;
        }
        setData(null);
        setError(true);
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted) {
          inFlight.current = false;
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedAccount, retryCount]);

  if (loading) return <SkeletonCard />;

  if (error) {
    return (
      <div className="px-frame bg-[var(--card)] p-6">
        <p className="text-sm text-[var(--muted-foreground)]">
          {t("unavailable")}
        </p>
        <button
          type="button"
          className="px-btn px-btn-sm mt-3 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={retrySeconds > 0}
          onClick={() => {
            if (inFlight.current || (retryAt !== null && Date.now() < retryAt))
              return;
            inFlight.current = true;
            setLoading(true);
            setRetryCount((count) => count + 1);
          }}
        >
          {retrySeconds > 0
            ? t("retryIn", { seconds: retrySeconds })
            : t("retry")}
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="px-frame bg-[var(--card)] p-6">
        <div className="flex h-[200px] flex-col items-center justify-center text-center">
          <Sparkles
            className="mb-3 h-8 w-8 text-[var(--muted-foreground)]"
            aria-hidden="true"
          />
          <p className="text-sm text-[var(--muted-foreground)]">{t("empty")}</p>
        </div>
      </div>
    );
  }

  const formattedDate = mounted
    ? format.dateTime(new Date(data.generatedAt), {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";

  // Both periods have commits but the change rounds to 0%: show "no change"
  // rather than a coloured ↑ 0% / ↓ 0%. Empty windows are hidden via noData.
  const flatTrend = !data.trend.fromZero && data.trend.percentage === 0;
  const trendMessage = data.trend.fromZero
    ? "trendFromZero"
    : flatTrend
      ? "trendFlat"
      : "trend";

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)] flex items-center gap-2">
            <span aria-hidden="true" className="text-accent">
              ✦
            </span>
            {t("title")}
          </h2>
          {!data.trend.noData && (
            <p className="text-xs text-[var(--muted-foreground)] mt-0.5">
              {t.rich(trendMessage, {
                change: (label) => (
                  <span
                    className={
                      flatTrend
                        ? "font-medium"
                        : data.trend.direction === "up"
                          ? "text-[var(--success)] font-medium"
                          : "text-[var(--destructive)] font-medium"
                    }
                  >
                    {!flatTrend && (
                      <>{data.trend.direction === "up" ? "↑" : "↓"}&nbsp;</>
                    )}
                    {data.trend.fromZero || flatTrend
                      ? label
                      : format.number(data.trend.percentage / 100, {
                          style: "percent",
                          maximumFractionDigits: 2,
                        })}
                  </span>
                ),
              })}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--muted-foreground)]">
            {formattedDate}
          </span>
          <button
            type="button"
            onClick={() => setIsCollapsed((v) => !v)}
            className="text-sm text-[var(--muted-foreground)] hover:text-[var(--card-foreground)] transition-colors"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t("expand") : t("collapse")}
          >
            {isCollapsed ? "›" : "‹"}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className="mt-4 space-y-3">
          {data.aiSummary && (
            <div className="rounded-lg bg-accent/10 border border-accent/30 p-4">
              <p className="text-xs font-semibold text-accent mb-1.5 uppercase tracking-wide">
                {t("weeklySummary")}
              </p>
              <p
                className="text-sm text-[var(--card-foreground)] leading-relaxed"
                dangerouslySetInnerHTML={{
                  __html:
                    mounted && typeof window !== "undefined"
                      ? DOMPurify.sanitize(data.aiSummary)
                      : "",
                }}
              />
            </div>
          )}

          {data.insights.length > 0 ? (
            data.insights.map((insight) => (
              <InsightCard key={insight.id} insight={insight} />
            ))
          ) : !data.aiSummary ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              {t("noInsights")}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
