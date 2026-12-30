"use client";

import React, { useState, useEffect } from "react";
import { useFormatter, useTranslations } from "next-intl";
import DOMPurify from "dompurify";
import { ChevronDown, Compass, ThumbsUp, TriangleAlert } from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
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
  trend: { direction: "up" | "down"; percentage: number; fromZero?: boolean };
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

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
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
        if (!r.ok) throw new Error("API error");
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
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedAccount]);

  if (loading || error || !data)
    return (
      <Widget title={t("title")} tone="var(--c-purple)" busy={loading}>
        <WidgetMessage error={error}>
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
      <p>
        {t.rich(data.trend.fromZero ? "trendFromZero" : "trend", {
          change: (label) => (
            <b
              className={
                data.trend.direction === "up"
                  ? "!text-[var(--success)]"
                  : "!text-[var(--destructive)]"
              }
            >
              {data.trend.direction === "up" ? "↑" : "↓"}&nbsp;
              {data.trend.fromZero
                ? label
                : format.number(data.trend.percentage / 100, {
                    style: "percent",
                    maximumFractionDigits: 2,
                  })}
            </b>
          ),
        })}
      </p>

      {!isCollapsed && (
        <div className="hq-mentor">
          {data.aiSummary && (
            <p
              aria-label={t("weeklySummary")}
              className="hq-mentor__summary"
              dangerouslySetInnerHTML={{
                __html:
                  mounted && typeof window !== "undefined"
                    ? DOMPurify.sanitize(data.aiSummary)
                    : "",
              }}
            />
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
