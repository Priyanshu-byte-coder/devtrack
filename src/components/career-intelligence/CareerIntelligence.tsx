"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FolderOpen, RefreshCw, ScanSearch, Sparkles } from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { parseResumeExport } from "@/lib/cv/cv-import";
import { useLocale, useTranslations } from "next-intl";

import RoleSelector from "./RoleSelector";
import ContributionAnalysisPanel from "./ContributionAnalysisPanel";
import ContributionStats from "./ContributionStats";
import ResumePreview from "./ResumePreview";
import ExportPanel from "./ExportPanel";

import type {
  CVFlowStep,
  ContributionClassification,
  TargetRole,
  ResumeContent,
  ExportFormat,
} from "@/types/cv-types";

type ResumeDraft = {
  content: ResumeContent;
  edited: boolean;
};

const ANALYSIS_STEP_KEYS = [
  { until: 25, key: "fetchingRepos" as const },
  { until: 55, key: "readingPrs" as const },
  { until: 80, key: "detectingTech" as const },
  { until: 97, key: "scoringDomains" as const },
];

/** Turns an API error body ({ error }) or plain text into a readable message. */
async function readError(
  res: Response,
  fallback: string,
  t: (key: string) => string
): Promise<string> {
  const text = await res.text().catch(() => "");
  let parsed: { error?: unknown; message?: unknown } | null = null;
  try {
    parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
  } catch {
    // not JSON
  }

  if (parsed?.error === "GITHUB_RATE_LIMITED") {
    return t("errors.rateLimited");
  }
  if (parsed?.error === "token_expired" || res.status === 401) {
    return t("errors.sessionExpired");
  }
  if (typeof parsed?.error === "string") {
    return parsed.error;
  }
  if (typeof parsed?.message === "string") {
    return parsed.message;
  }
  return fallback;
}

function filenameFrom(res: Response, fallback: string): string {
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return match?.[1] ?? fallback;
}

function StepHeading({
  n,
  title,
  done,
}: {
  n: number;
  title: string;
  done?: boolean;
}) {
  return (
    <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
      <span
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
          done
            ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
            : "border border-[var(--border)] text-[var(--muted-foreground)]"
        }`}
        aria-hidden="true"
      >
        {n}
      </span>
      {title}
    </h2>
  );
}

export default function CareerIntelligence() {
  const t = useTranslations("careerIntelligence");
  const tCommon = useTranslations("common");
  const locale = useLocale();

  const [step, setStep] = useState<CVFlowStep>("idle");
  const [restoring, setRestoring] = useState(true);
  const [importing, setImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<ResumeContent | null>(
    null
  );
  const resumeFileInput = useRef<HTMLInputElement>(null);
  const [progressValue, setProgressValue] = useState(0);
  const [progressKey, setProgressKey] = useState<
    (typeof ANALYSIS_STEP_KEYS)[number]["key"]
  >(ANALYSIS_STEP_KEYS[0].key);
  const [analysis, setAnalysis] = useState<ContributionClassification | null>(
    null
  );
  const [selectedRole, setSelectedRole] = useState<TargetRole | null>(null);
  const [draftsByRole, setDraftsByRole] = useState(
    () => new Map<string, ResumeDraft>()
  );
  const [regenerateOnConfirm, setRegenerateOnConfirm] = useState<
    boolean | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const progressTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const draftKey = (role: TargetRole) => JSON.stringify([locale, role]);
  const selectedDraft = selectedRole
    ? draftsByRole.get(draftKey(selectedRole))
    : undefined;
  const resumeContent = selectedDraft?.content;

  // Pick up a cached analysis (24 h) so returning users skip step 1.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/cv/analyze", { cache: "no-store" })
      .then(async (res) =>
        res.ok
          ? ((await res.json()) as { analysis?: ContributionClassification })
          : null
      )
      .then((data) => {
        if (cancelled || !data?.analysis) return;
        setAnalysis(data.analysis);
        setStep("analyzed");
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
      if (progressTimer.current) clearInterval(progressTimer.current);
    };
  }, []);

  const startProgress = () => {
    stopProgress();
    setProgressValue(0);
    setProgressKey(ANALYSIS_STEP_KEYS[0].key);
    let value = 0;
    progressTimer.current = setInterval(() => {
      const current = ANALYSIS_STEP_KEYS.find((s) => value < s.until);
      if (!current) return;
      value += 1;
      setProgressValue(value);
      setProgressKey(current.key);
    }, 120);
  };

  const stopProgress = () => {
    if (progressTimer.current) clearInterval(progressTimer.current);
    progressTimer.current = null;
  };

  const handleRoleSelect = (role: TargetRole) => {
    setSelectedRole(role);
    setRegenerateOnConfirm(null);
    setStep((currentStep) => {
      if (currentStep === "analyzing" || currentStep === "generating") {
        return currentStep;
      }
      return draftsByRole.has(draftKey(role)) ? "generated" : "analyzed";
    });
  };

  const handleResumeContentChange = (updated: ResumeContent) => {
    const role = selectedRole ?? updated.role;
    const draft = { content: updated, edited: true };
    setDraftsByRole((prev) =>
      new Map(prev)
        .set(draftKey(role), draft)
        .set(draftKey(updated.role), draft)
    );
  };

  const handleAnalyze = async (forceRefresh = false) => {
    const previousStep = step;
    const hadAnalysis = Boolean(analysis);
    setRegenerateOnConfirm(null);
    setStep("analyzing");
    setError(null);
    startProgress();

    try {
      const endpoint = forceRefresh
        ? "/api/cv/analyze?refresh=true"
        : "/api/cv/analyze";
      const res = await fetch(endpoint, {
        method: "POST",
        ...(forceRefresh ? { cache: "no-store" as const } : {}),
      });
      if (!res.ok) {
        throw new Error(await readError(res, t("errors.analyzeFailed"), t));
      }
      const data = (await res.json()) as {
        analysis: ContributionClassification;
        cached?: boolean;
      };
      stopProgress();
      setProgressValue(100);
      setAnalysis(data.analysis);
      const invalidateDrafts =
        forceRefresh || hadAnalysis || data.cached === false;
      if (invalidateDrafts) {
        setDraftsByRole(
          (prev) => new Map([...prev].filter(([, draft]) => draft.edited))
        );
      }
      const keepSelectedDraft =
        selectedDraft && (!invalidateDrafts || selectedDraft.edited);
      setStep(keepSelectedDraft ? "generated" : "analyzed");
    } catch (err) {
      stopProgress();
      setStep(hadAnalysis || selectedDraft ? previousStep : "idle");
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      toast.error(message);
    }
  };

  const handleGenerate = (regenerate: boolean) => {
    if (!selectedRole) {
      toast.error(t("errors.pickRoleFirst"));
      return;
    }
    if (selectedDraft?.edited) {
      setRegenerateOnConfirm(regenerate);
      return;
    }
    void generateResume(selectedRole, regenerate);
  };

  const generateResume = async (
    targetRole: TargetRole,
    regenerate: boolean
  ) => {
    setStep("generating");
    setError(null);

    try {
      const res = await fetch("/api/cv/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: targetRole, regenerate, analysis }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, t("errors.generateFailed"), t));
      }
      const data = (await res.json()) as { content: ResumeContent };
      setDraftsByRole((prev) =>
        new Map(prev).set(draftKey(targetRole), {
          content: data.content,
          edited: false,
        })
      );
      setStep("generated");
      requestAnimationFrame(() =>
        document
          .getElementById("resume-preview")
          ?.scrollIntoView?.({ behavior: "smooth", block: "start" })
      );
    } catch (err) {
      setStep(
        draftsByRole.has(draftKey(targetRole)) ? "generated" : "analyzed"
      );
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      toast.error(message);
    }
  };

  const openResume = (content: ResumeContent) => {
    setDraftsByRole((prev) =>
      new Map(prev).set(draftKey(content.role), { content, edited: true })
    );
    setSelectedRole(content.role);
    setStep("generated");
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    setImporting(true);
    setError(null);
    try {
      const content = parseResumeExport(await file.text());
      if (draftsByRole.get(draftKey(content.role))?.edited) {
        setPendingImport(content);
      } else {
        openResume(content);
      }
    } catch {
      setError(t("openSavedResume.invalidFile"));
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!resumeContent) return;
    setStep("exporting");

    try {
      const res = await fetch("/api/cv/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, content: resumeContent }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, t("errors.exportFailed"), t));
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameFrom(
        res,
        `resume.${format === "markdown" ? "md" : format}`
      );
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("errors.downloadFailed")
      );
    } finally {
      setStep("generated");
    }
  };

  const hasResume =
    Boolean(resumeContent) && (step === "generated" || step === "exporting");
  const busy =
    importing ||
    step === "analyzing" ||
    step === "generating" ||
    step === "exporting";

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={t("header.title")}
        description={t("header.description")}
        actions={
          <>
            <input
              ref={resumeFileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImport}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={restoring || busy}
              onClick={() => resumeFileInput.current?.click()}
            >
              <FolderOpen aria-hidden="true" />
              {t("openSavedResume.button")}
            </Button>
            {analysis && !busy && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleAnalyze(true)}
                title={t("header.reScanTooltip")}
              >
                <ScanSearch aria-hidden="true" />
                {t("header.reScan")}
              </Button>
            )}
          </>
        }
      />

      {error && (
        <p
          role="alert"
          className="mb-6 rounded-lg border border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] px-3 py-2 text-sm text-[var(--destructive)]"
        >
          {error}
        </p>
      )}

      <div className="space-y-8">
        {/* 1. Analysis */}
        <section aria-labelledby="resume-step-1">
          <div id="resume-step-1">
            <StepHeading
              n={1}
              title={t("steps.footprint")}
              done={Boolean(analysis)}
            />
          </div>

          {restoring ? (
            <div
              className="h-28 animate-pulse rounded-xl bg-[var(--card-muted)]"
              aria-busy="true"
            />
          ) : step === "analyzing" ? (
            <div className="px-frame bg-[var(--card)] p-5" aria-live="polite">
              <div className="mb-2 flex justify-between text-sm">
                <span className="text-[var(--foreground)]">
                  {t(`analysis.${progressKey}`)}
                </span>
                <span className="tabular-nums text-[var(--muted-foreground)]">
                  {new Intl.NumberFormat(locale).format(progressValue)}%
                </span>
              </div>
              <Progress value={progressValue} />
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">
                {t("analysis.durationHint")}
              </p>
            </div>
          ) : analysis ? (
            <div className="space-y-4">
              <ContributionStats
                scores={analysis.contributionScores}
                domains={analysis.domains}
              />
              <ContributionAnalysisPanel analysis={analysis} />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4 px-frame bg-[var(--card)] p-5">
              <div className="max-w-xl">
                <p className="text-sm font-medium text-[var(--foreground)]">
                  {t("analysis.promptTitle")}
                </p>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {t("analysis.promptDescription")}
                </p>
              </div>
              <Button onClick={() => handleAnalyze(false)} disabled={busy}>
                <ScanSearch aria-hidden="true" />
                {t("analysis.analyzeButton")}
              </Button>
            </div>
          )}
        </section>

        {/* 2. Role + generate */}
        {analysis && step !== "analyzing" && (
          <section aria-labelledby="resume-step-2">
            <div id="resume-step-2">
              <StepHeading
                n={2}
                title={t("steps.targetRole")}
                done={hasResume}
              />
            </div>
            <div className="px-frame bg-[var(--card)] p-5">
              <p className="mb-4 text-sm text-[var(--muted-foreground)]">
                {t("roles.subtitle")}
              </p>
              <RoleSelector
                selectedRole={selectedRole}
                onRoleSelect={handleRoleSelect}
                disabled={busy}
              />
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button
                  disabled={!selectedRole || busy}
                  onClick={() => handleGenerate(false)}
                >
                  <Sparkles aria-hidden="true" />
                  {step === "generating"
                    ? t("roles.writingResume")
                    : t("roles.generateResume")}
                </Button>
                {hasResume && resumeContent?.role === selectedRole && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleGenerate(true)}
                  >
                    <RefreshCw aria-hidden="true" />
                    {t("roles.regenerate")}
                  </Button>
                )}
                {step === "generating" && (
                  <span
                    className="text-xs text-[var(--muted-foreground)]"
                    aria-live="polite"
                  >
                    {t("roles.generatingDraftHint")}
                  </span>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 3. Preview + export */}
        {hasResume && resumeContent && (
          <section
            aria-labelledby="resume-step-3"
            id="resume-preview"
            className="scroll-mt-20"
          >
            <div
              id="resume-step-3"
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <StepHeading n={3} title={t("steps.reviewAndDownload")} />
            </div>
            <div className="mb-4">
              <ExportPanel
                content={resumeContent}
                onExport={handleExport}
                disabled={busy}
              />
            </div>
            <ResumePreview
              content={resumeContent}
              onContentChange={handleResumeContentChange}
            />
          </section>
        )}
      </div>

      <ConfirmModal
        isOpen={pendingImport !== null}
        title={t("openSavedResume.replaceTitle")}
        message={t("openSavedResume.replaceMessage")}
        confirmLabel={t("openSavedResume.button")}
        cancelLabel={tCommon("cancel")}
        confirmVariant="destructive"
        onConfirm={() => {
          if (pendingImport) openResume(pendingImport);
          setPendingImport(null);
        }}
        onCancel={() => setPendingImport(null)}
      />
      <ConfirmModal
        isOpen={regenerateOnConfirm !== null}
        title={t("roles.replaceDraft.title")}
        message={t("roles.replaceDraft.message")}
        confirmLabel={t("roles.replaceDraft.confirm")}
        cancelLabel={tCommon("cancel")}
        confirmVariant="destructive"
        onConfirm={() => {
          if (selectedRole && regenerateOnConfirm !== null) {
            setRegenerateOnConfirm(null);
            void generateResume(selectedRole, regenerateOnConfirm);
          }
        }}
        onCancel={() => setRegenerateOnConfirm(null)}
      />
    </div>
  );
}
