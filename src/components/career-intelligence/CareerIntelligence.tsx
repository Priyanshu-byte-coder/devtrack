"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FolderOpen, RefreshCw, ScanSearch } from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import PageHeader from "@/components/shell/PageHeader";
import { WidgetMessage } from "@/components/dashboard/Widget";
import { parseResumeExport } from "@/lib/cv/cv-import";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";

import RoleSelector from "./RoleSelector";
import ContributionAnalysisPanel from "./ContributionAnalysisPanel";
import ContributionStats from "./ContributionStats";
import ResumePreview from "./ResumePreview";
import ExportPanel from "./ExportPanel";
import Printer from "./Printer";
import "@/components/dashboard/parts.css";
import "./career.css";

import type {
  CVFlowStep,
  ContributionClassification,
  TargetRole,
  ResumeContent,
  ExportFormat,
} from "@/types/cv-types";
import { ShownError, shownMessage } from "@/lib/shown-error";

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
  t: (key: string) => string,
  locale: string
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
  return serverMessage(locale, parsed?.error ?? parsed?.message, fallback);
}

function filenameFrom(res: Response, fallback: string): string {
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return match?.[1] ?? fallback;
}

function StepHeading({
  n,
  id,
  title,
  done,
}: {
  n: number;
  id: string;
  title: string;
  done?: boolean;
}) {
  return (
    <h2 id={id} className="cv-step" data-done={done || undefined}>
      <span aria-hidden="true">{n}</span>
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
    () => new Map<TargetRole, ResumeDraft>()
  );
  const [regenerateOnConfirm, setRegenerateOnConfirm] = useState<
    boolean | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const progressTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const selectedDraft = selectedRole
    ? draftsByRole.get(selectedRole)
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
      return draftsByRole.has(role) ? "generated" : "analyzed";
    });
  };

  const handleResumeContentChange = (updated: ResumeContent) => {
    const role = selectedRole ?? updated.role;
    const draft = { content: updated, edited: true };
    setDraftsByRole((prev) =>
      new Map(prev).set(role, draft).set(updated.role, draft)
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
        throw new ShownError(
          await readError(res, t("errors.analyzeFailed"), t, locale)
        );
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
      const message = shownMessage(err, t("errors.analyzeFailed"));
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
        throw new ShownError(
          await readError(res, t("errors.generateFailed"), t, locale)
        );
      }
      const data = (await res.json()) as { content: ResumeContent };
      setDraftsByRole((prev) =>
        new Map(prev).set(targetRole, { content: data.content, edited: false })
      );
      setStep("generated");
      requestAnimationFrame(() =>
        document
          .getElementById("resume-preview")
          ?.scrollIntoView?.({ behavior: "smooth", block: "start" })
      );
    } catch (err) {
      setStep(draftsByRole.has(targetRole) ? "generated" : "analyzed");
      const message = shownMessage(err, t("errors.generateFailed"));
      setError(message);
      toast.error(message);
    }
  };

  const openResume = (content: ResumeContent) => {
    setDraftsByRole((prev) =>
      new Map(prev).set(content.role, { content, edited: true })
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
      if (draftsByRole.get(content.role)?.edited) {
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
        throw new ShownError(
          await readError(res, t("errors.exportFailed"), t, locale)
        );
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
      toast.error(shownMessage(err, t("errors.downloadFailed")));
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
    <>
      <PageHeader
        title={t("header.title")}
        actions={
          <>
            <input
              ref={resumeFileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImport}
            />
            <button
              type="button"
              className="nd-line nd-chip !min-h-11"
              disabled={restoring || busy}
              onClick={() => resumeFileInput.current?.click()}
            >
              <FolderOpen aria-hidden="true" className="h-5 w-5" />
              {t("openSavedResume.button")}
            </button>
            {analysis && !busy && (
              <button
                type="button"
                className="nd-line nd-chip !min-h-11"
                onClick={() => handleAnalyze(true)}
                title={t("header.reScanTooltip")}
              >
                <ScanSearch aria-hidden="true" className="h-5 w-5" />
                {t("header.reScan")}
              </button>
            )}
          </>
        }
      />

      <div className="cv-page">
        {error && (
          <div role="alert" className="cv-wide">
            <WidgetMessage error>{error}</WidgetMessage>
          </div>
        )}

        <div className="cv-steps">
          {/* 1. Analysis */}
          <section aria-labelledby="resume-step-1">
            <StepHeading
              n={1}
              id="resume-step-1"
              title={t("steps.footprint")}
              done={Boolean(analysis)}
            />
            {restoring ? (
              <div className="dash-wait h-44" aria-busy="true" />
            ) : step === "analyzing" ? (
              <div aria-live="polite">
                <p className="cv-domain">
                  <strong>{t(`analysis.${progressKey}`)}</strong>
                  <b>{new Intl.NumberFormat(locale).format(progressValue)}%</b>
                </p>
                <div
                  className="dash-meter"
                  role="progressbar"
                  aria-valuenow={progressValue}
                  aria-label={t("steps.footprint")}
                >
                  <span style={{ width: `${progressValue}%` }} />
                </div>
                <p className="mt-4">{t("analysis.durationHint")}</p>
              </div>
            ) : analysis ? (
              <ContributionStats scores={analysis.contributionScores} />
            ) : (
              <>
                <p className="cv-lead">{t("analysis.promptTitle")}</p>
                <button
                  type="button"
                  className="nd-btn my-6"
                  onClick={() => handleAnalyze(false)}
                  disabled={busy}
                >
                  <ScanSearch aria-hidden="true" className="h-5 w-5" />
                  {t("analysis.analyzeButton")}
                </button>
                <p>{t("analysis.promptDescription")}</p>
              </>
            )}
          </section>

          {/* 2. Role + generate */}
          {analysis && step !== "analyzing" && (
            <section aria-labelledby="resume-step-2">
              <StepHeading
                n={2}
                id="resume-step-2"
                title={t("steps.targetRole")}
                done={hasResume}
              />
              <RoleSelector
                selectedRole={selectedRole}
                onRoleSelect={handleRoleSelect}
                disabled={busy}
              />
              <div className="nd-row mt-7">
                <button
                  type="button"
                  className={hasResume ? "nd-btn nd-btn-alt" : "nd-btn"}
                  disabled={!selectedRole || busy}
                  onClick={() => handleGenerate(false)}
                >
                  {step === "generating"
                    ? t("roles.writingResume")
                    : t("roles.generateResume")}
                </button>
                {hasResume && resumeContent?.role === selectedRole && (
                  <button
                    type="button"
                    className="nd-btn nd-btn-alt"
                    disabled={busy}
                    onClick={() => handleGenerate(true)}
                  >
                    <RefreshCw aria-hidden="true" className="h-5 w-5" />
                    {t("roles.regenerate")}
                  </button>
                )}
              </div>
              <p className="mt-4" aria-live="polite">
                {step === "generating"
                  ? t("roles.generatingDraftHint")
                  : t("roles.subtitle")}
              </p>
            </section>
          )}
        </div>

        {/* 3. Preview + export */}
        {hasResume && resumeContent ? (
          <section
            aria-labelledby="resume-step-3"
            id="resume-preview"
            className="min-w-0 scroll-mt-20"
          >
            <StepHeading
              n={3}
              id="resume-step-3"
              title={t("steps.reviewAndDownload")}
            />
            <ExportPanel
              content={resumeContent}
              onExport={handleExport}
              disabled={busy}
            />
            <ResumePreview
              content={resumeContent}
              analysis={analysis}
              onContentChange={handleResumeContentChange}
            />
          </section>
        ) : (
          <Printer printing={step === "generating"} />
        )}

        {analysis && step !== "analyzing" && (
          <div className="cv-wide">
            <ContributionAnalysisPanel analysis={analysis} />
          </div>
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
    </>
  );
}
