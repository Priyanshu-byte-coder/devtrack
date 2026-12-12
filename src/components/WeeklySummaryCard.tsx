"use client";

import { ChevronDown, Download, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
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
import { SkeletonBlock } from "./WidgetSkeleton";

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
  const { selectedAccount } = useAccount();
  const [report, setReport] = useState<{
    accountScope: string | null;
    data: WeeklySummaryData;
  } | null>(null);
  const summary =
    report && report.accountScope === selectedAccount ? report.data : null;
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

  // Use a fixed field order rather than the API object's property order.
  const metricsFingerprint =
    summary &&
    JSON.stringify([
      summary.commits.current,
      summary.commits.previous,
      summary.commits.delta,
      summary.commits.trend,
      summary.prs.thisWeek.opened,
      summary.prs.thisWeek.merged,
      summary.prs.lastWeek.opened,
      summary.prs.lastWeek.merged,
      summary.streak,
      summary.topRepo,
      summary.activeDays.thisWeek,
      summary.activeDays.lastWeek,
      summary.daysIntoWeek ?? null,
    ]);
  const visibleAiText =
    summary &&
    !loading &&
    summary.complete !== false &&
    metricsFingerprint &&
    matchesSummaryIdentity(ai.identity, {
      accountScope: selectedAccount,
      metricsFingerprint,
    }) &&
    (!ai.rateLimitReset || ai.rateLimitReset.getTime() > Date.now())
      ? ai.text
      : null;

  const visibleAiError =
    summary &&
    !loading &&
    metricsFingerprint &&
    matchesSummaryIdentity(ai.errorIdentity, {
      accountScope: selectedAccount,
      metricsFingerprint,
    })
      ? ai.error
      : null;

  const maxCommits = summary?.commits
    ? Math.max(summary.commits.current, summary.commits.previous, 1)
    : 1;

  const maxPRs = summary?.prs
    ? Math.max(summary.prs.thisWeek.merged, summary.prs.lastWeek.merged, 1)
    : 1;

  const maxActiveDays = summary?.activeDays
    ? Math.max(summary.activeDays.thisWeek, summary.activeDays.lastWeek, 1)
    : 1;

  const getIssuesCount = (
    val: { opened: number; closed: number } | number | undefined
  ) => {
    if (typeof val === "number") return val;
    if (val && typeof val === "object") return val.closed;
    return 0;
  };

  const issuesThisWeek = getIssuesCount(summary?.issues?.thisWeek);
  const issuesLastWeek = getIssuesCount(summary?.issues?.lastWeek);

  const maxIssues = summary?.issues
    ? Math.max(issuesThisWeek, issuesLastWeek, 1)
    : 1;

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
      !metricsFingerprint ||
      ai.loading ||
      (ai.rateLimitReset && ai.rateLimitReset.getTime() > Date.now())
    )
      return;

    const identity: WeeklySummaryIdentity = {
      accountScope: selectedAccount,
      metricsFingerprint,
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
            error: body.error ?? t("generateFailed"),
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
    metricsFingerprint,
    selectedAccount,
    ai.loading,
    ai.rateLimitReset,
    githubLogin,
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

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="flex items-center justify-between">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("title")}
        </h2>
        <div className="flex items-center gap-2">
          {summary &&
            summary.complete !== false &&
            !loading &&
            !visibleAiText &&
            !ai.loading &&
            !rateLimitMessage && (
              <button
                type="button"
                onClick={handleGenerateSummary}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--card-foreground)]"
                aria-label={t("generateAria")}
                title={t("generateAria")}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("summarise")}</span>
              </button>
            )}
          {summary && !loading && (
            <button
              type="button"
              onClick={handleDownload}
              className="text-sm text-[var(--muted-foreground)] transition-colors hover:text-[var(--card-foreground)]"
              aria-label={t("downloadAria")}
              title={t("downloadAria")}
            >
              <Download className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCollapsed((value) => !value)}
            className="text-sm text-[var(--muted-foreground)] transition-colors hover:text-[var(--card-foreground)]"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t("expandAria") : t("collapseAria")}
            suppressHydrationWarning
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!isCollapsed &&
        (loading ? (
          <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            className="mt-4 space-y-3"
          >
            <span className="sr-only">{t("loadingAria")}</span>
            {[1, 2, 3, 4, 5].map((i) => (
              <SkeletonBlock key={i} className="h-20 rounded-lg" />
            ))}
          </div>
        ) : githubAuthInvalid ? (
          <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-6 text-center space-y-3">
            <p className="text-sm text-[var(--muted-foreground)]">
              {t("reconnectMessage")}
            </p>
            <button
              type="button"
              onClick={() => {
                void signOut({ redirect: false }).then(() => {
                  void signIn("github", { callbackUrl: "/dashboard" });
                });
              }}
              className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
            >
              {t("reconnectButton")}
            </button>
          </div>
        ) : error ? (
          <div className="mt-4 rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-[var(--destructive)]">
            {error}
          </div>
        ) : summary && summary.commits && summary.prs && summary.activeDays ? (
          <div className="mt-4 space-y-4">
            {summary.complete === false && (
              <p
                role="status"
                className="text-xs text-[var(--muted-foreground)]"
              >
                {t("partialData", {
                  reason:
                    summary.partialReason ?? t("partialDataDefaultReason"),
                })}
              </p>
            )}

            {ai.loading && (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="flex items-center gap-2 bg-[var(--control)] p-4"
              >
                <Sparkles className="h-4 w-4 animate-pulse text-[var(--muted-foreground)]" />
                <span className="text-sm text-[var(--muted-foreground)]">
                  {t("generatingSummary")}
                </span>
              </div>
            )}

            {visibleAiError && !ai.loading && (
              <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-[var(--destructive)]">
                {visibleAiError}
              </div>
            )}

            {rateLimitMessage && !ai.loading && (
              <div className="border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)]">
                {rateLimitMessage}
              </div>
            )}

            {visibleAiText && !ai.loading && (
              <div className="border border-[var(--border)] bg-[var(--control)] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t("aiSummaryHeading")}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--border)] hover:text-[var(--card-foreground)]"
                    aria-label={t("copyAria")}
                    title={t("copyLabel")}
                  >
                    <CopyFeedback
                      copied={isCopied()}
                      label={t("copyLabel")}
                      iconClassName="h-3 w-3"
                      className="gap-1"
                    />
                  </button>
                </div>
                <p className="text-sm leading-relaxed text-[var(--card-foreground)]">
                  {visibleAiText}
                </p>
              </div>
            )}

            {/* Commits Comparison */}
            <div className="bg-[var(--control)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-[var(--muted-foreground)]">
                  {t("commits")}
                </span>
                <span className="text-base font-semibold text-[var(--card-foreground)]">
                  {summary.commits.current}
                  {summary.commits.trend !== "same" && (
                    <span
                      className="ml-2 text-sm font-medium"
                      style={{
                        color:
                          summary.commits.trend === "up"
                            ? "var(--success)"
                            : "var(--destructive)",
                      }}
                    >
                      {summary.commits.trend === "up" ? "+" : "-"}
                      {Math.abs(summary.commits.delta)}
                    </span>
                  )}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("lastWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--muted-foreground)]"
                        style={{
                          width: `${((summary.commits.previous / maxCommits) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("thisWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--success)]"
                        style={{
                          width: `${((summary.commits.current / maxCommits) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* PRs Comparison */}
            <div className="bg-[var(--control)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-[var(--muted-foreground)]">
                  {t("prsMerged")}
                </span>
                <span className="text-base font-semibold text-[var(--card-foreground)]">
                  {summary.prs.thisWeek.merged}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("lastWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--muted-foreground)]"
                        style={{
                          width: `${((summary.prs.lastWeek.merged / maxPRs) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("thisWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--success)]"
                        style={{
                          width: `${((summary.prs.thisWeek.merged / maxPRs) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Issues Resolved */}
            {summary.issues && (
              <div className="bg-[var(--control)] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm text-[var(--muted-foreground)]">
                    {t("issuesResolved")}
                  </span>
                  <span className="text-base font-semibold text-[var(--card-foreground)]">
                    {issuesThisWeek}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-xs text-[var(--muted-foreground)]">
                      {t("lastWeek")}
                    </span>
                    <div className="flex-1">
                      <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                        <div
                          className="h-full bg-[var(--muted-foreground)] opacity-50 rounded-full transition-[width] duration-500 ease-out"
                          style={{
                            width: `${((issuesLastWeek / maxIssues) * 100).toFixed(0)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-xs text-[var(--muted-foreground)]">
                      {t("thisWeek")}
                    </span>
                    <div className="flex-1">
                      <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                        <div
                          className="h-full bg-[var(--success)]"
                          style={{
                            width: `${((issuesThisWeek / maxIssues) * 100).toFixed(0)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Active Days Comparison */}
            <div className="bg-[var(--control)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-[var(--muted-foreground)]">
                  {t("activeDays")}
                </span>
                <span className="text-base font-semibold text-[var(--card-foreground)]">
                  {summary.activeDays.thisWeek} / 7
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("lastWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--muted-foreground)]"
                        style={{
                          width: `${((summary.activeDays.lastWeek / maxActiveDays) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs text-[var(--muted-foreground)]">
                    {t("thisWeek")}
                  </span>
                  <div className="flex-1">
                    <div className="h-2 overflow-hidden rounded bg-[var(--border)]">
                      <div
                        className="h-full bg-[var(--success)]"
                        style={{
                          width: `${((summary.activeDays.thisWeek / maxActiveDays) * 100).toFixed(0)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Productivity Score */}
            {summary.productivityScore && (
              <div className="bg-[var(--control)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-[var(--muted-foreground)]">
                    {t("productivityScore")}
                  </span>
                  <span className="text-base font-semibold text-[var(--card-foreground)]">
                    {summary.productivityScore.current}
                    <span
                      className="ml-2 text-sm font-medium"
                      style={{
                        color:
                          summary.productivityScore.current >=
                          summary.productivityScore.previous
                            ? "var(--success)"
                            : "var(--destructive)",
                      }}
                    >
                      {summary.productivityScore.current >=
                      summary.productivityScore.previous
                        ? "+"
                        : ""}
                      {summary.productivityScore.current -
                        summary.productivityScore.previous}{" "}
                      {t("vsLastWeek")}
                    </span>
                  </span>
                </div>
              </div>
            )}

            {/* Streak & Top Repo */}
            <div className="space-y-3">
              <div className="flex items-center justify-between bg-[var(--control)] p-4">
                <span className="text-sm text-[var(--muted-foreground)]">
                  {t("streak")}
                </span>
                <span className="text-base font-semibold text-[var(--card-foreground)]">
                  {t("dayStreak", { count: summary.streak })}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 bg-[var(--control)] p-4">
                <span className="shrink-0 text-sm text-[var(--muted-foreground)]">
                  {t("topRepo")}
                </span>
                <span
                  className="min-w-0 truncate text-base font-semibold text-[var(--card-foreground)]"
                  title={summary.topRepo ?? undefined}
                >
                  {summary.topRepo?.split("/").pop() ?? "-"}
                </span>
              </div>
            </div>
          </div>
        ) : null)}
    </div>
  );
}
