"use client";

import { ChevronDown, Download, Sparkles } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { signOut, signIn, useSession } from "next-auth/react";
import {
  readStoredAiSummary,
  storeAiSummary,
} from "@/lib/weekly-ai-summary-storage";
import { SkeletonBlock } from "./WidgetSkeleton";

const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;
const AVAILABILITY_TIMEOUT_MS = 10_000;

interface AvailabilityRequest {
  controller: AbortController;
  deadline: ReturnType<typeof setTimeout>;
}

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
  complete?: boolean;
  partialReason?: string;
}

interface AiSummaryState {
  text: string | null;
  loading: boolean;
  error: string | null;
  rateLimitReset: Date | null;
}

export default function WeeklySummaryCard() {
  const t = useTranslations("activity.weeklySummary");
  const { selectedAccount } = useAccount();
  const [summary, setSummary] = useState<WeeklySummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [githubAuthInvalid, setGithubAuthInvalid] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const [ai, setAi] = useState<AiSummaryState>({
    text: null,
    loading: false,
    error: null,
    rateLimitReset: null,
  });
  const { copy, isCopied } = useCopyToClipboard();
  const { data: session, status: sessionStatus } = useSession();
  const githubLogin = session?.githubLogin ?? null;
  const githubId = session?.githubId ?? null;
  const availabilityRequest = useRef<AvailabilityRequest | null>(null);
  const [availabilityCheck, setAvailabilityCheck] = useState<
    "idle" | "pending" | "failed"
  >("idle");

  const cancelAvailabilityCheck = useCallback(() => {
    const request = availabilityRequest.current;
    if (!request) return;
    availabilityRequest.current = null;
    clearTimeout(request.deadline);
    request.controller.abort();
  }, []);

  // Invalidate at commit, before a response can update the new context.
  useBrowserLayoutEffect(() => {
    setAvailabilityCheck("idle");
    return cancelAvailabilityCheck;
  }, [
    githubId,
    githubLogin,
    sessionStatus,
    selectedAccount,
    cancelAvailabilityCheck,
  ]);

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
            rateLimitReset: stored.rateLimitReset,
          }
    );
  }, [githubLogin]);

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

  const fetchSummary = useCallback(() => {
    setLoading(true);
    setError(null);
    setGithubAuthInvalid(false);

    const url =
      selectedAccount !== null
        ? `/api/metrics/weekly-summary?accountId=${encodeURIComponent(selectedAccount)}`
        : "/api/metrics/weekly-summary";

    fetch(url)
      .then(async (r) => {
        const data = await r.json();
        if (data?.error === "token_expired") {
          setGithubAuthInvalid(true);
          return null;
        }
        if (!r.ok) throw new Error("API error");
        return data as WeeklySummaryData;
      })
      .then((data) => {
        if (!data) return;
        setSummary(data);
      })
      .catch(() => setError(t("errorMessage")))
      .finally(() => setLoading(false));
  }, [selectedAccount, t]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const handleDownload = () => {
    if (!summary) return;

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
${ai.text ? `\nAI Summary\n----------\n${ai.text}` : ""}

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
    if (!summary || ai.loading) return;

    cancelAvailabilityCheck();
    setAvailabilityCheck("idle");
    setAi((prev) => ({ ...prev, loading: true, error: null }));

    fetch("/api/ai/weekly-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commits: summary.commits,
        prs: summary.prs,
        streak: summary.streak,
        topRepo: summary.topRepo,
        activeDays: summary.activeDays,
      }),
    })
      .then(async (r) => {
        const body = await r.json();
        if (r.status === 409 && body.code === "WEEKLY_SUMMARY_CLAIM_CHANGED") {
          setAi((prev) => ({
            ...prev,
            loading: false,
            error: t("claimChanged"),
          }));
          return;
        }
        if (r.status === 429) {
          const resetDate = body.rateLimitReset
            ? new Date(body.rateLimitReset)
            : null;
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
            error: body.error ?? "Failed to generate summary",
          }));
          return;
        }
        const resetDate = body.rateLimitReset
          ? new Date(body.rateLimitReset)
          : null;
        if (githubLogin && body.summary && resetDate) {
          storeAiSummary(githubLogin, body.summary, resetDate);
        }
        setAi((prev) => ({
          ...prev,
          loading: false,
          error: null,
          rateLimitReset: resetDate,
          text: body.summary ?? null,
        }));
      })
      .catch(() => {
        setAi((prev) => ({
          ...prev,
          loading: false,
          error: "Could not reach the summary service. Please try again.",
        }));
      });
  }, [summary, ai.loading, githubLogin, cancelAvailabilityCheck, t]);

  const handleCheckAvailability = async () => {
    if (availabilityRequest.current || ai.loading) return;

    const request: AvailabilityRequest = {
      controller: new AbortController(),
      deadline: setTimeout(() => {
        if (availabilityRequest.current !== request) return;
        // Recover even when the transport never settles after abort.
        cancelAvailabilityCheck();
        setAvailabilityCheck("failed");
      }, AVAILABILITY_TIMEOUT_MS),
    };
    availabilityRequest.current = request;
    setAvailabilityCheck("pending");
    try {
      const response = await fetch("/api/ai/weekly-summary", {
        cache: "no-store",
        signal: request.controller.signal,
      });
      if (availabilityRequest.current !== request) return;
      if (!response.ok) throw new Error("Availability check failed");
      const body = await response.json();
      if (availabilityRequest.current !== request) return;

      if (body?.eligible === true && body.rateLimitReset === null) {
        setAi((prev) => ({ ...prev, rateLimitReset: null }));
      } else if (
        body?.eligible === false &&
        typeof body.rateLimitReset === "string" &&
        Date.parse(body.rateLimitReset) > Date.now()
      ) {
        const reset = new Date(body.rateLimitReset);
        setAi((prev) => ({ ...prev, rateLimitReset: reset }));
      } else {
        throw new Error("Invalid availability response");
      }
      setAvailabilityCheck("idle");
    } catch {
      if (availabilityRequest.current === request)
        setAvailabilityCheck("failed");
    } finally {
      if (availabilityRequest.current === request) {
        clearTimeout(request.deadline);
        availabilityRequest.current = null;
      }
    }
  };

  const handleCopy = useCallback(async () => {
    if (!ai.text) return;
    if (!(await copy(ai.text))) {
      toast.error(t("copyFailed"));
    }
  }, [ai.text, copy, t]);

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
            !loading &&
            (!ai.text || ai.rateLimitReset === null) &&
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
          {summary && (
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

            {ai.error && !ai.loading && (
              <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-[var(--destructive)]">
                {ai.error}
              </div>
            )}

            {rateLimitMessage && !ai.loading && (
              <div className="border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)]">
                <div>{rateLimitMessage}</div>
                <button
                  type="button"
                  onClick={handleCheckAvailability}
                  disabled={availabilityCheck === "pending"}
                  className="mt-2 rounded px-1.5 py-0.5 text-xs font-medium underline underline-offset-2 hover:text-[var(--card-foreground)] disabled:opacity-50"
                >
                  {t("checkAvailability")}
                </button>
                <div role="status" aria-live="polite">
                  {availabilityCheck === "pending" && t("checkingAvailability")}
                  {availabilityCheck === "failed" && t("availabilityError")}
                </div>
              </div>
            )}

            {ai.text && !ai.loading && (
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
                  {ai.text}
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
