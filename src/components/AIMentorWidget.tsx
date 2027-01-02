"use client";

import React, { useState, useEffect, useRef } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronDown, Compass, ThumbsUp, TriangleAlert } from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { useAccount } from "@/components/AccountContext";
import AiMarkdown from "@/components/AiMarkdown";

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

const SEVERITY = {
  positive: { color: "var(--c-green)", icon: ThumbsUp },
  neutral: { color: "var(--c-cyan)", icon: Compass },
  warning: { color: "var(--c-red)", icon: TriangleAlert },
} satisfies Record<Insight["severity"], object>;

function InsightRow({ insight }: { insight: Insight }) {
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
  const { color, icon: Icon } = SEVERITY[insight.severity];
  return (
    <li>
      <span style={{ background: color }}>
        <Icon aria-hidden="true" />
      </span>
      <p>
        <b>{title}</b>
        <br />
        {description}
      </p>
    </li>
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

  if (loading || error || !data)
    return (
      <Widget title={t("title")} tone="var(--c-purple)" busy={loading}>
        <WidgetMessage
          error={error}
          action={
            error && (
              <button
                type="button"
                className="nd-btn nd-btn-alt"
                disabled={retrySeconds > 0}
                onClick={() => {
                  if (
                    inFlight.current ||
                    (retryAt !== null && Date.now() < retryAt)
                  )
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
            )
          }
        >
          <p role={loading ? "status" : undefined}>
            {loading ? t("loading") : error ? t("unavailable") : t("empty")}
          </p>
        </WidgetMessage>
      </Widget>
    );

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
    <Widget
      title={t("title")}
      tone="var(--c-purple)"
      controls={
        <>
          <span>{formattedDate}</span>
          <button
            type="button"
            onClick={() => setIsCollapsed((v) => !v)}
            className="nd-line dash-key ![--line:#b061ff]"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t("expand") : t("collapse")}
          >
            <ChevronDown
              className={isCollapsed ? undefined : "rotate-180"}
              aria-hidden="true"
            />
          </button>
        </>
      }
    >
      {!data.trend.noData && (
        <p>
          {t.rich(trendMessage, {
            change: (label) => (
              <b
                className={
                  flatTrend
                    ? undefined
                    : data.trend.direction === "up"
                      ? "!text-[var(--success)]"
                      : "!text-[var(--destructive)]"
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
              </b>
            ),
          })}
        </p>
      )}

      {!isCollapsed && (
        <div className="hq-mentor">
          {data.aiSummary && (
            <div aria-label={t("weeklySummary")} className="hq-mentor__summary">
              <AiMarkdown text={data.aiSummary} />
            </div>
          )}

          {data.insights.length > 0 ? (
            <ul>
              {data.insights.map((insight) => (
                <InsightRow key={insight.id} insight={insight} />
              ))}
            </ul>
          ) : !data.aiSummary ? (
            <p>{t("noInsights")}</p>
          ) : null}
        </div>
      )}
    </Widget>
  );
}
