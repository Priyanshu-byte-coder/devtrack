"use client";

import React, { useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  CircleDot,
  Compass,
  ExternalLink,
  FilePlus2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { cn } from "@/lib/utils";
import { safeExternalHref } from "@/lib/safe-url";
import { MAX_JD_CHARS, MIN_JD_CHARS } from "@/lib/cv/jd-extractor";
import type {
  ContributionClassification,
  ResumeBulletPoint,
  TargetRole,
} from "@/types/cv-types";
import type {
  CVJobMatchResponse,
  FitBand,
  GapQuestEffort,
  JobMatchResult,
  MatchStatus,
} from "@/types/cv-job-match";

interface JobFitPanelProps {
  analysis: ContributionClassification;
  hasResume: boolean;
  disabled?: boolean;
  onApplyToResume: (
    role: TargetRole,
    bullets: ResumeBulletPoint[],
    shouldGenerate: boolean
  ) => void;
}

type StatusFilter = "all" | MatchStatus;

const SAMPLE_JOB_POSTING = `AI Engineering Intern

You'll work with us on user-facing AI features: AI mentor insights, AI resume and contribution analysis, coding insights, and developer personality reports. Real users, real code reviews, and everything you build ships to production.

We're looking for someone who:
- Writes TypeScript and React (or Python and is happy to learn TypeScript)
- Has built something with LLM APIs and structured outputs
- Can find their way around an existing codebase and write unit tests
- Bonus: PostgreSQL, Redis caching, or Next.js experience`;

const FIT_BAND_COLOR: Record<FitBand, string> = {
  strong: "var(--success)",
  promising: "var(--accent)",
  stretch: "var(--warning)",
  early: "var(--destructive)",
};

const STATUS_COLOR: Record<MatchStatus, string> = {
  proven: "var(--success)",
  partial: "var(--warning)",
  gap: "var(--destructive)",
};

async function readMatchError(
  res: Response,
  fallback: string
): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Non-JSON response
  }
  return fallback;
}

export default function JobFitPanel({
  analysis,
  hasResume,
  disabled = false,
  onApplyToResume,
}: JobFitPanelProps) {
  const t = useTranslations("careerIntelligence");
  const locale = useLocale();
  const textareaId = useId();
  const { copy, isCopied } = useCopyToClipboard();

  const [jobDescription, setJobDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<JobMatchResult | null>(null);
  const [wasCached, setWasCached] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const trimmedLength = jobDescription.trim().length;
  const canSubmit = !loading && !disabled && trimmedLength >= MIN_JD_CHARS;

  const reqLabelById = useMemo(() => {
    const map = new Map<string, string>();
    if (!matchResult) return map;
    for (const rm of matchResult.requirementMatches) {
      map.set(rm.requirement.id, rm.requirement.label);
    }
    return map;
  }, [matchResult]);

  const filteredRequirements = useMemo(() => {
    if (!matchResult) return [];
    if (statusFilter === "all") return matchResult.requirementMatches;
    return matchResult.requirementMatches.filter(
      (rm) => rm.status === statusFilter
    );
  }, [matchResult, statusFilter]);

  const formatNumber = (n: number) => new Intl.NumberFormat(locale).format(n);

  const handleAnalyzeFit = async (regenerate = false) => {
    const trimmed = jobDescription.trim();
    if (trimmed.length < MIN_JD_CHARS || loading) return;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/cv/match-job", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription: trimmed,
          regenerate,
          analysis,
        }),
      });

      if (!res.ok) {
        throw new Error(
          await readMatchError(res, t("jobMatch.errors.matchFailed"))
        );
      }

      const data = (await res.json()) as CVJobMatchResponse;
      setMatchResult(data.result);
      setWasCached(Boolean(data.cached));
      setStatusFilter("all");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("jobMatch.errors.matchFailed");
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    if (!(await copy(text, key))) {
      toast.error(t("errors.copySectionFailed"));
    }
  };

  const handleApplyBullets = (shouldGenerate: boolean) => {
    if (!matchResult) return;
    const bullets: ResumeBulletPoint[] = matchResult.tailoredBullets.map(
      (b) => ({
        text: b.text,
        repository: b.repository,
        confidence: b.confidence,
        technologies: b.technologies,
      })
    );
    onApplyToResume(matchResult.jobSpec.roleTitle, bullets, shouldGenerate);
  };

  const effortLabel = (effort: GapQuestEffort) =>
    t(`jobMatch.efforts.${effort}`);

  const fitColor = matchResult
    ? FIT_BAND_COLOR[matchResult.summary.fitBand]
    : "var(--accent)";

  return (
    <div className="space-y-6">
      {/* JD Input Form */}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void handleAnalyzeFit(false);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={textareaId}
            className="text-sm font-medium text-[var(--foreground)]"
          >
            {t("jobMatch.inputLabel")}
          </label>
          <button
            type="button"
            disabled={loading || disabled}
            onClick={() => setJobDescription(SAMPLE_JOB_POSTING)}
            className="text-xs font-medium text-[var(--accent)] underline-offset-4 hover:underline disabled:opacity-50"
          >
            {t("jobMatch.loadSample")}
          </button>
        </div>

        <Textarea
          id={textareaId}
          value={jobDescription}
          onChange={(e) =>
            setJobDescription(e.target.value.slice(0, MAX_JD_CHARS))
          }
          disabled={loading || disabled}
          placeholder={t("jobMatch.inputPlaceholder")}
          className="min-h-[150px] font-sans text-sm leading-relaxed"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs tabular-nums text-[var(--muted-foreground)]">
            {trimmedLength < MIN_JD_CHARS
              ? t("jobMatch.minCharsHint", {
                  min: formatNumber(MIN_JD_CHARS),
                  current: formatNumber(trimmedLength),
                })
              : t("jobMatch.charCount", {
                  current: formatNumber(trimmedLength),
                  max: formatNumber(MAX_JD_CHARS),
                })}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {matchResult && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canSubmit}
                onClick={() => void handleAnalyzeFit(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {t("jobMatch.reanalyze")}
              </Button>
            )}
            <Button type="submit" disabled={!canSubmit}>
              <Briefcase className="h-4 w-4" aria-hidden="true" />
              {loading ? t("jobMatch.analyzing") : t("jobMatch.analyzeButton")}
            </Button>
          </div>
        </div>
      </form>

      {error && (
        <p
          role="alert"
          className="border border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] px-3 py-2 text-sm text-[var(--destructive)]"
        >
          {error}
        </p>
      )}

      {loading && (
        <div
          role="status"
          aria-busy="true"
          aria-live="polite"
          className="space-y-3"
        >
          <span className="sr-only">{t("jobMatch.analyzingAria")}</span>
          <div className="h-24 animate-pulse bg-[var(--card-muted)]" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="h-28 animate-pulse bg-[var(--card-muted)]" />
            <div className="h-28 animate-pulse bg-[var(--card-muted)]" />
          </div>
        </div>
      )}

      {!loading && matchResult && (
        <div className="space-y-6">
          {/* 1. Fit Score Arcade HUD */}
          <div className="px-frame bg-[var(--card-muted)] p-5 space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                  {t("jobMatch.hud.detectedRole")}
                </p>
                <h3 className="text-lg font-bold text-[var(--foreground)]">
                  {matchResult.jobSpec.roleTitle}
                </h3>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {t("jobMatch.hud.mustHaveCoverage", {
                    proven: formatNumber(matchResult.summary.mustHaveProven),
                    total: formatNumber(matchResult.summary.mustHaveTotal),
                  })}
                </p>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div
                    className="font-pixel text-3xl tabular-nums leading-none"
                    style={{ color: fitColor }}
                  >
                    {formatNumber(matchResult.summary.fitScore)}%
                  </div>
                  <div
                    className="mt-1 inline-block border px-2 py-0.5 font-pixel text-[10px] uppercase tracking-wider"
                    style={{
                      color: fitColor,
                      borderColor: `color-mix(in srgb, ${fitColor} 40%, var(--border))`,
                      backgroundColor: `color-mix(in srgb, ${fitColor} 12%, var(--card))`,
                    }}
                  >
                    {t(`jobMatch.fitBands.${matchResult.summary.fitBand}`)}
                  </div>
                </div>
              </div>
            </div>

            {/* Score bar */}
            <div
              className="h-2.5 w-full overflow-hidden border border-[var(--border)] bg-[var(--background)]"
              role="progressbar"
              aria-valuenow={matchResult.summary.fitScore}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("jobMatch.hud.scoreBarAria")}
            >
              <div
                className="h-full transition-[width] duration-700"
                style={{
                  width: `${matchResult.summary.fitScore}%`,
                  backgroundColor: fitColor,
                }}
              />
            </div>

            {/* Counters + Grounding Audit Badge */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-medium text-[var(--success)]">
                  {t("jobMatch.hud.provenCount", {
                    count: formatNumber(matchResult.summary.provenCount),
                  })}
                </span>
                <span className="border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-medium text-[var(--warning)]">
                  {t("jobMatch.hud.partialCount", {
                    count: formatNumber(matchResult.summary.partialCount),
                  })}
                </span>
                <span className="border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 font-medium text-[var(--destructive)]">
                  {t("jobMatch.hud.gapCount", {
                    count: matchResult.summary.gapCount,
                  })}
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] text-[var(--muted-foreground)]">
                <ShieldCheck
                  className="h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                  aria-hidden="true"
                />
                <span className="leading-snug">
                  {matchResult.verification.source === "ai"
                    ? t("jobMatch.hud.verifiedAi", {
                        kept: formatNumber(matchResult.tailoredBullets.length),
                      })
                    : t("jobMatch.hud.verifiedDeterministic")}
                  {matchResult.verification.ungroundedNumbersBlocked > 0 && (
                    <span className="text-[var(--warning)]">
                      {" "}
                      ·{" "}
                      {t("jobMatch.hud.blockedClaims", {
                        count: formatNumber(
                          matchResult.verification.ungroundedNumbersBlocked
                        ),
                      })}
                    </span>
                  )}
                  {wasCached && (
                    <span className="text-[var(--muted-foreground)]">
                      {" "}
                      · {t("jobMatch.hud.cached")}
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Requirement Evidence Matrix */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--foreground)]">
                {t("jobMatch.matrix.title")}
              </h4>
              <div
                role="tablist"
                aria-label={t("jobMatch.matrix.filterAria")}
                className="inline-flex border border-[var(--border)] bg-[var(--background)] p-0.5 text-xs"
              >
                {(
                  [
                    {
                      id: "all" as const,
                      count: matchResult.requirementMatches.length,
                    },
                    {
                      id: "proven" as const,
                      count: matchResult.summary.provenCount,
                    },
                    {
                      id: "partial" as const,
                      count: matchResult.summary.partialCount,
                    },
                    {
                      id: "gap" as const,
                      count: matchResult.summary.gapCount,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={cn(
                      "px-2.5 py-1 font-medium transition-colors",
                      statusFilter === tab.id
                        ? "bg-[var(--control)] text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    )}
                  >
                    {t(`jobMatch.matrix.filters.${tab.id}`, {
                      count: formatNumber(tab.count),
                    })}
                  </button>
                ))}
              </div>
            </div>

            {filteredRequirements.length === 0 ? (
              <p className="border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--muted-foreground)]">
                {t("jobMatch.matrix.emptyFilter")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredRequirements.map((rm) => {
                  const statusColor = STATUS_COLOR[rm.status];
                  const StatusIcon =
                    rm.status === "proven"
                      ? CheckCircle2
                      : rm.status === "partial"
                        ? CircleDot
                        : AlertTriangle;

                  return (
                    <div
                      key={rm.requirement.id}
                      className="border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <StatusIcon
                            className="h-4 w-4 shrink-0"
                            style={{ color: statusColor }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-sm font-semibold text-[var(--foreground)]">
                            {rm.requirement.label}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="border border-[var(--border)] bg-[var(--card-muted)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--muted-foreground)]">
                            {t(
                              `jobMatch.priorities.${rm.requirement.priority}`
                            )}
                          </span>
                          <span
                            className="border px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                            style={{
                              color: statusColor,
                              borderColor: `color-mix(in srgb, ${statusColor} 40%, var(--border))`,
                              backgroundColor: `color-mix(in srgb, ${statusColor} 12%, var(--card))`,
                            }}
                          >
                            {t(`jobMatch.statuses.${rm.status}`)}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
                        {rm.explanation}
                      </p>

                      {rm.evidenceRepos.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {rm.evidenceRepos.map((repo) => {
                            const href = safeExternalHref(repo.url);
                            return href ? (
                              <a
                                key={`${rm.requirement.id}-${repo.nameWithOwner}`}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={repo.reason}
                                className="inline-flex items-center gap-1 border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              >
                                {repo.name}
                                <ExternalLink
                                  className="h-2.5 w-2.5"
                                  aria-hidden="true"
                                />
                              </a>
                            ) : (
                              <span
                                key={`${rm.requirement.id}-${repo.nameWithOwner}`}
                                className="inline-flex items-center border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]"
                              >
                                {repo.name}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Verified JD-Tailored Bullets */}
          {matchResult.tailoredBullets.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--foreground)]">
                  {t("jobMatch.bullets.title")}
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  {hasResume ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleApplyBullets(false)}
                    >
                      <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("jobMatch.bullets.insertIntoResume")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleApplyBullets(true)}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("jobMatch.bullets.generateForRole")}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                {matchResult.tailoredBullets.map((bullet, idx) => {
                  const repoHref = safeExternalHref(bullet.repositoryUrl);
                  return (
                    <div
                      key={`${bullet.repository}-${idx}`}
                      className="border border-[var(--border)] bg-[var(--background)] p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {repoHref ? (
                            <a
                              href={repoHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-bold uppercase text-[var(--accent)] hover:underline"
                            >
                              {bullet.repository}
                              <ExternalLink
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="font-mono text-[11px] font-bold uppercase text-[var(--accent)]">
                              {bullet.repository}
                            </span>
                          )}
                          {bullet.requirementIds.map((reqId) => {
                            const label = reqLabelById.get(reqId);
                            if (!label) return null;
                            return (
                              <span
                                key={reqId}
                                className="border border-[var(--border)] bg-[var(--card-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]"
                              >
                                {t("jobMatch.bullets.proves", { label })}
                              </span>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(`jd-bullet-${idx}`, bullet.text)
                          }
                          aria-label={t("jobMatch.bullets.copyAria")}
                          title={t("jobMatch.bullets.copyAria")}
                          className="shrink-0 p-1 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--card-muted)] hover:text-[var(--foreground)]"
                        >
                          <CopyFeedback
                            copied={isCopied(`jd-bullet-${idx}`)}
                            iconOnly
                            iconClassName="h-3.5 w-3.5"
                          />
                        </button>
                      </div>

                      <p className="text-sm leading-relaxed text-[var(--foreground)]">
                        • {bullet.text}
                      </p>

                      {bullet.technologies.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {bullet.technologies.map((tech) => (
                            <span
                              key={tech}
                              className="border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Close-the-Gap Action Quests */}
          {matchResult.gapQuests.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Compass
                  className="h-4 w-4 text-[var(--accent)]"
                  aria-hidden="true"
                />
                <h4 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--foreground)]">
                  {t("jobMatch.quests.title")}
                </h4>
              </div>

              <div
                className={cn(
                  "grid grid-cols-1 gap-3",
                  matchResult.gapQuests.length === 2 && "md:grid-cols-2",
                  matchResult.gapQuests.length >= 3 && "md:grid-cols-3"
                )}
              >
                {matchResult.gapQuests.map((quest) => (
                  <div
                    key={quest.requirementId}
                    className="border border-[var(--border)] bg-[var(--card-muted)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
                          {quest.requirementLabel}
                        </span>
                        <span className="border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                          {effortLabel(quest.effort)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--foreground)]">
                        {quest.title}
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
                        {quest.action}
                      </p>
                    </div>

                    {quest.suggestedRepo && (
                      <p className="border-t border-[var(--border)] pt-2 font-mono text-[11px] text-[var(--muted-foreground)]">
                        {t("jobMatch.quests.targetRepo", {
                          repo: quest.suggestedRepo,
                        })}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. Grounded Application Pitch */}
          <div className="border border-[var(--border)] bg-[var(--card-muted)] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--foreground)]">
                {t("jobMatch.pitch.title")}
              </h4>
              <button
                type="button"
                onClick={() =>
                  void handleCopy("jd-pitch", matchResult.applicationPitch)
                }
                aria-label={t("jobMatch.pitch.copyAria")}
                className="inline-flex items-center gap-1 border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              >
                <CopyFeedback
                  copied={isCopied("jd-pitch")}
                  label={t("jobMatch.pitch.copyLabel")}
                  iconClassName="h-3.5 w-3.5"
                />
              </button>
            </div>
            <p className="text-sm leading-relaxed text-[var(--foreground)]">
              {matchResult.applicationPitch}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
