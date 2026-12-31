"use client";

import { ChevronDown, Download, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { signOut, signIn, useSession } from "next-auth/react";
import {
  matchesSummaryIdentity,
  type WeeklySummaryIdentity,
  readStoredAiSummary,
  storeAiSummary,
} from "@/lib/weekly-ai-summary-storage";
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

interface WeeklySummaryData {
  commits: {
    current: number;
    previous: number;
    delta: number;
    trend: "up" | "down" | "same";
  };
  prs: {
    thisWeek: { opened: number; merged: number };
    lastWeek: { opened: number; merged: number };
  };
  issues?: {
    thisWeek: { opened: number; closed: number } | number;
    lastWeek: { opened: number; closed: number } | number;
  };
  productivityScore?: {
    current: number;
    previous: number;
  };
  activeDays: { thisWeek: number; lastWeek: number };
  streak: number;
  topRepo: string | null;
  /** Days of this week so far; last week is counted up to the same point. */
  daysIntoWeek?: number;
  complete?: boolean;
  partialReason?: string;
}

interface AiSummaryState {
  text: string | null;
  identity: WeeklySummaryIdentity | null;
  loading: boolean;
  error: string | null;
  errorIdentity: WeeklySummaryIdentity | null;
  rateLimitReset: Date | null;
}

export default function WeeklySummaryCard() {
  const { data: session } = useSession();
  const githubLogin = session?.githubLogin?.toLowerCase() ?? null;
  return (
    <WeeklySummaryContent key={githubLogin ?? ""} githubLogin={githubLogin} />
  );
}

function WeeklySummaryContent({ githubLogin }: { githubLogin: string | null }) {
  const t = useTranslations("activity.weeklySummary");
  const hq = useTranslations("hq");
  const locale = useLocale();
  const { selectedAccount } = useAccount();
  const [report, setReport] = useState<{
    accountScope: string | null;
    data: WeeklySummaryData;
  } | null>(null);
  const summary =
    report && report.accountScope === selectedAccount ? report.data : null;
  const partialDataWarning =
    summary?.complete === false
      ? t("partialData", {
          reason: serverMessage(
            locale,
            summary.partialReason,
            t("partialDataDefaultReason")
          ),
        })
      : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [githubAuthInvalid, setGithubAuthInvalid] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const [ai, setAi] = useState<AiSummaryState>({
    text: null,
    identity: null,
    loading: false,
    error: null,
    errorIdentity: null,
    rateLimitReset: null,
  });
  const { copy, isCopied } = useCopyToClipboard();

  // The API allows one summary per 24 hours and does not return it again, so
  // bring back the one generated earlier instead of only showing the notice
  // that today's summary is already used.
  useEffect(() => {
    if (!githubLogin) return;
    const stored = readStoredAiSummary(githubLogin);
    if (!stored) return;
    setAi((prev) =>
      prev.text || prev.loading
        ? prev
        : {
            ...prev,
            text: stored.text,
            identity: stored.identity,
            rateLimitReset: stored.rateLimitReset,
          }
    );
  }, [githubLogin]);

  const visibleAiText =
    summary &&
    !loading &&
    summary.complete !== false &&
    matchesSummaryIdentity(ai.identity, {
      accountScope: selectedAccount,
    }) &&
    (!ai.rateLimitReset || ai.rateLimitReset.getTime() > Date.now())
      ? ai.text
      : null;

  const visibleAiError =
    summary &&
    !loading &&
    matchesSummaryIdentity(ai.errorIdentity, {
      accountScope: selectedAccount,
    })
      ? ai.error
      : null;

  const getIssuesCount = (
    val: { opened: number; closed: number } | number | undefined
  ) => {
    if (typeof val === "number") return val;
    if (val && typeof val === "object") return val.closed;
    return 0;
  };

  const issuesThisWeek = getIssuesCount(summary?.issues?.thisWeek);
  const issuesLastWeek = getIssuesCount(summary?.issues?.lastWeek);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setReport(null);
    setError(null);
    setGithubAuthInvalid(false);

    const params = new URLSearchParams({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    if (selectedAccount !== null) params.set("accountId", selectedAccount);

    fetch(`/api/metrics/weekly-summary?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        const data = await r.json();
        if (controller.signal.aborted) return;
        if (data?.error === "token_expired") {
          setGithubAuthInvalid(true);
          return;
        }
        if (!r.ok) throw new Error("API error");
        setReport({
          accountScope: selectedAccount,
          data: data as WeeklySummaryData,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(t("errorMessage"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [selectedAccount, t]);

  const handleDownload = () => {
    if (!summary || loading) return;

    const scoreDiff = summary.productivityScore
      ? summary.productivityScore.current - summary.productivityScore.previous
      : 0;
    const scoreSign = scoreDiff >= 0 ? "+" : "";

    const reportText = `
========================================
       WEEKLY PRODUCTIVITY REPORT
========================================
${partialDataWarning ? `\n${partialDataWarning}\n` : ""}
Commits This Week   : ${summary.commits.current}
Commits Last Week   : ${summary.commits.previous}
Change              : ${summary.commits.trend === "up" ? "+" : summary.commits.trend === "down" ? "-" : ""}${Math.abs(summary.commits.delta)}

PRs Opened          : ${summary.prs.thisWeek.opened}
PRs Merged          : ${summary.prs.thisWeek.merged}
${
  summary.issues
    ? `\nIssues Resolved     : ${issuesThisWeek}
Issues Last Week    : ${issuesLastWeek}`
    : ""
}

Active Days         : ${summary.activeDays.thisWeek} / 7
Current Streak      : ${summary.streak} days
Top Repository      : ${summary.topRepo ?? "-"}
${summary.productivityScore ? `\nProductivity Score  : ${summary.productivityScore.current} (${scoreSign}${scoreDiff} vs last week)` : ""}
${visibleAiText ? `\nAI Summary\n----------\n${visibleAiText}` : ""}

========================================
    `.trim();

    const blob = new Blob([reportText], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "weekly-summary-report.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGenerateSummary = useCallback(() => {
    if (
      !summary ||
      loading ||
      summary.complete === false ||
      ai.loading ||
      (ai.rateLimitReset && ai.rateLimitReset.getTime() > Date.now())
    )
      return;

    const identity: WeeklySummaryIdentity = {
      accountScope: selectedAccount,
    };

    setAi((prev) => ({
      ...prev,
      loading: true,
      error: null,
      errorIdentity: null,
    }));

    fetch("/api/ai/weekly-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commits: summary.commits,
        prs: summary.prs,
        streak: summary.streak,
        topRepo: summary.topRepo,
        activeDays: summary.activeDays,
        daysIntoWeek: summary.daysIntoWeek,
      }),
    })
      .then(async (r) => {
        // A gateway timeout or crash can answer with an HTML page; that is a
        // failed generation, not an unreachable service.
        const body = await r.json().catch(() => ({}));
        // Only the 24h window's 429 says when the next summary is due. The
        // shared hourly AI quota answers 429 without rateLimitReset, and the
        // route gives the 24h window back, so show its message as an error.
        if (r.status === 429 && body.rateLimitReset) {
          const resetDate = new Date(body.rateLimitReset);
          setAi((prev) => ({
            ...prev,
            loading: false,
            error: null,
            rateLimitReset: resetDate,
          }));
          return;
        }
        if (!r.ok) {
          setAi((prev) => ({
            ...prev,
            loading: false,
            error:
              r.status === 401
                ? t("unauthorized")
                : serverMessage(locale, body.error, t("generateFailed")),
            errorIdentity: identity,
          }));
          return;
        }
        const resetDate = body.rateLimitReset
          ? new Date(body.rateLimitReset)
          : null;
        if (githubLogin && body.summary && resetDate) {
          storeAiSummary(githubLogin, body.summary, resetDate, identity);
        }
        setAi((prev) => ({
          ...prev,
          loading: false,
          error: null,
          rateLimitReset: resetDate,
          text: body.summary ?? null,
          identity,
        }));
      })
      .catch(() => {
        setAi((prev) => ({
          ...prev,
          loading: false,
          error: t("serviceUnreachable"),
          errorIdentity: identity,
        }));
      });
  }, [
    summary,
    loading,
    selectedAccount,
    ai.loading,
    ai.rateLimitReset,
    githubLogin,
    locale,
    t,
  ]);

  const handleCopy = useCallback(async () => {
    if (!visibleAiText) return;
    if (!(await copy(visibleAiText))) {
      toast.error(t("copyFailed"));
    }
  }, [visibleAiText, copy, t]);

  const rateLimitMessage = (() => {
    if (!ai.rateLimitReset) return null;
    const now = Date.now();
    const resetMs = ai.rateLimitReset.getTime() - now;
    if (resetMs <= 0) return null;
    const hours = Math.floor(resetMs / 3_600_000);
    const minutes = Math.floor((resetMs % 3_600_000) / 60_000);
    if (hours > 0) {
      return t("rateLimitHours", { hours, minutes });
    }
    return t("rateLimitMinutes", { minutes });
  })();

  const scoreDelta = summary?.productivityScore
    ? summary.productivityScore.current - summary.productivityScore.previous
    : 0;
  const comparisons = summary?.commits
    ? [
        {
          label: t("commits"),
          color: "var(--c-cyan)",
          value: summary.commits.current,
          delta: summary.commits.trend !== "same" && (
            <span data-trend={summary.commits.trend}>
              {summary.commits.trend === "up" ? "+" : "-"}
              {Math.abs(summary.commits.delta)}
            </span>
          ),
          now: summary.commits.current,
          before: summary.commits.previous,
        },
        {
          label: t("prsMerged"),
          color: "var(--c-purple)",
          value: summary.prs?.thisWeek.merged,
          now: summary.prs?.thisWeek.merged ?? 0,
          before: summary.prs?.lastWeek.merged ?? 0,
        },
        ...(summary.issues
          ? [
              {
                label: t("issuesResolved"),
                color: "var(--c-gold)",
                value: issuesThisWeek,
                now: issuesThisWeek,
                before: issuesLastWeek,
              },
            ]
          : []),
        {
          label: t("activeDays"),
          color: "var(--c-green)",
          value: `${summary.activeDays?.thisWeek} / 7`,
          now: summary.activeDays?.thisWeek ?? 0,
          before: summary.activeDays?.lastWeek ?? 0,
        },
      ]
    : [];

  return (
    <Widget
      title={t("title")}
      tone="var(--c-green)"
      controls={
        <>
          {summary &&
            summary.complete !== false &&
            !loading &&
            !visibleAiText &&
            !ai.loading &&
            !rateLimitMessage && (
              <button
                type="button"
                onClick={handleGenerateSummary}
                className="nd-line nd-chip ![--line:var(--c-purple)]"
                aria-label={t("generateAria")}
                title={t("generateAria")}
              >
                <Sparkles className="h-5 w-5" aria-hidden="true" />
                {t("summarise")}
              </button>
            )}
          {summary && !loading && (
            <button
              type="button"
              onClick={handleDownload}
              className="nd-line dash-key"
              aria-label={t("downloadAria")}
              title={t("downloadAria")}
            >
              <Download aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCollapsed((value) => !value)}
            className="nd-line dash-key"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t("expandAria") : t("collapseAria")}
            suppressHydrationWarning
          >
            <ChevronDown
              className={isCollapsed ? undefined : "rotate-180"}
              aria-hidden="true"
            />
          </button>
        </>
      }
    >
      {isCollapsed ? null : loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("loadingAria")}</span>
          <div className="dash-wait h-[230px]" />
        </div>
      ) : githubAuthInvalid ? (
        <WidgetMessage
          action={
            <button
              type="button"
              onClick={() => {
                void signOut({ redirect: false }).then(() => {
                  const { pathname, search } = window.location;
                  void signIn("github", {
                    callbackUrl: `${pathname}${search}`,
                  });
                });
              }}
              className="nd-btn"
            >
              {t("reconnectButton")}
            </button>
          }
        >
          <p>{t("reconnectMessage")}</p>
        </WidgetMessage>
      ) : error ? (
        <WidgetMessage error>
          <p>{error}</p>
        </WidgetMessage>
      ) : summary && summary.commits && summary.prs && summary.activeDays ? (
        <>
          {partialDataWarning && (
            <p role="status" className="mb-6">
              {partialDataWarning}
            </p>
          )}
          {ai.loading ? (
            <p role="status" aria-busy="true" className="mb-8 text-lg">
              {t("generatingSummary")}
            </p>
          ) : (
            <>
              {visibleAiError && (
                <p role="alert" className="mb-6 text-[var(--destructive)]">
                  {visibleAiError}
                </p>
              )}
              {visibleAiText && (
                <div className="mb-10">
                  <h3 className="dash-ink nd-h3 mb-3 [--ink:var(--c-purple)]">
                    {t("aiSummaryHeading")}
                  </h3>
                  <p className="mb-4 max-w-[70ch] text-xl text-[var(--foreground)]">
                    {visibleAiText}
                  </p>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="nd-line nd-chip"
                    aria-label={t("copyAria")}
                    title={t("copyLabel")}
                  >
                    <CopyFeedback
                      copied={isCopied()}
                      label={t("copyLabel")}
                      copiedLabel={hq("copied")}
                      copiedClassName=""
                    />
                  </button>
                </div>
              )}
              {rateLimitMessage && <p className="mb-8">{rateLimitMessage}</p>}
            </>
          )}

          <ul className="dash-versus">
            {comparisons.map(({ label, value, delta, now, before, color }) => (
              <li key={label} style={{ ["--tone" as string]: color }}>
                <b>
                  {value}
                  {delta}
                </b>
                <strong>{label}</strong>
                <Bar label={t("thisWeek")} value={now} of={before} />
                <Bar label={t("lastWeek")} value={before} of={now} past />
              </li>
            ))}
          </ul>

          <Facts
            facts={[
              ...(summary.productivityScore
                ? [
                    {
                      label: t("productivityScore"),
                      value: summary.productivityScore.current,
                      note: `${scoreDelta >= 0 ? "+" : ""}${scoreDelta} ${t("vsLastWeek")}`,
                      tooltip: {
                        label: t("productivityScoreInfoLabel"),
                        body: t("productivityScoreTooltip"),
                      },
                    },
                  ]
                : []),
              {
                label: t("streak"),
                value: t("dayStreak", { count: summary.streak }),
              },
              {
                label: t("topRepo"),
                value: summary.topRepo?.split("/").pop() ?? "-",
              },
            ]}
          />
        </>
      ) : null}
    </Widget>
  );
}

/** One week's share of the bigger of the two. */
function Bar({
  label,
  value,
  of,
  past,
}: {
  label: string;
  value: number;
  of: number;
  past?: boolean;
}) {
  return (
    <p data-past={past || undefined}>
      <span>{label}</span>
      <i>
        <i style={{ width: `${(value / Math.max(value, of, 1)) * 100}%` }} />
      </i>
    </p>
  );
}
