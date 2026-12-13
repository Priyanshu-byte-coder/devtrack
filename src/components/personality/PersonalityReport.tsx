"use client";

import { useState } from "react";
import PageHeader from "@/components/shell/PageHeader";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Sparkles, ChevronRight, RefreshCw } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import PersonalityCard from "@/components/PersonalityCard";
import PersonalityRadar from "@/components/PersonalityRadar";
import type { PersonalityReport as PersonalityReportData } from "@/lib/personality-analysis";

type Step = "idle" | "loading" | "ready" | "insufficient";

type Minimum = { commits: number; activeDays: number };

export default function PersonalityReport() {
  const t = useTranslations("personality");
  const { data: session } = useSession();
  const [step, setStep] = useState<Step>("idle");
  const [regenerating, setRegenerating] = useState(false);
  const [report, setReport] = useState<PersonalityReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minimum, setMinimum] = useState<Minimum | null>(null);

  const username = session?.githubLogin ?? "you";

  async function fetchReport(refresh = false) {
    if (step === "loading" || regenerating) return;

    const hasExistingReport = report !== null;
    if (hasExistingReport) {
      setRegenerating(true);
    } else {
      setStep("loading");
    }
    setError(null);

    try {
      // Commit hours are bucketed on the server, so it needs to know which
      // clock to read them on.
      const params = new URLSearchParams({
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (refresh) params.set("refresh", "true");

      const res = await fetch(`/api/personality?${params}`);

      if (res.status === 429) {
        const retryAfter = res.headers.get("Retry-After");
        throw new Error(
          retryAfter
            ? t("errors.rateLimitWithRetry", {
                minutes: Math.ceil(Number(retryAfter) / 60),
              })
            : t("errors.rateLimit")
        );
      }

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || t("errors.generateFailed"));
      }

      const json = await res.json();
      if (json.insufficientActivity) {
        // Not an error: there is just nothing to read yet. Drop any report
        // on screen, since it no longer matches the user's activity.
        setReport(null);
        setMinimum(json.minimum as Minimum);
        setStep("insufficient");
        return;
      }
      setReport(json.data as PersonalityReportData);
      setStep("ready");
      toast.success(t("ready.successToast"));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      if (!hasExistingReport) {
        setStep("idle");
      }
      toast.error(message);
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title={t("header.title")}
        description={t("header.description")}
      />

      {error && step !== "loading" && (
        <div
          role="alert"
          className="flex items-center gap-3 border-2 border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] p-4 text-sm text-[var(--destructive)]"
        >
          <span className="font-semibold">{t("errors.errorPrefix")}</span>
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {step === "idle" && (
        <Card>
          <CardHeader className="text-center py-8 space-y-2">
            <CardTitle className="font-pixel text-lg leading-snug">
              {t("initial.title")}
            </CardTitle>
            <CardDescription className="max-w-md mx-auto">
              {t("initial.description")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center pb-8">
            <button
              type="button"
              onClick={() => fetchReport(false)}
              className="px-btn max-w-full text-center leading-snug"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              {t("initial.generateButton")}
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          </CardContent>
        </Card>
      )}

      {step === "loading" && (
        <Card className="p-8">
          <div className="py-12 flex flex-col items-center justify-center gap-4">
            <div className="h-10 w-10 rounded-full border-4 border-[var(--accent)] border-t-transparent motion-safe:animate-spin" />
            <div className="text-center space-y-1">
              <p className="font-pixel text-sm">{t("loading.title")}</p>
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("loading.subtitle")}
              </p>
            </div>
          </div>
        </Card>
      )}

      {step === "insufficient" && minimum && (
        <Card>
          <CardHeader className="text-center py-8 space-y-2">
            <CardTitle className="font-pixel text-lg leading-snug">
              {t("insufficient.title")}
            </CardTitle>
            <CardDescription className="max-w-md mx-auto">
              {t("insufficient.description", {
                commits: minimum.commits,
                activeDays: minimum.activeDays,
              })}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {step === "ready" && report && (
        <div className="space-y-6">
          <PersonalityCard report={report} username={username} />

          <Card className="p-6 md:p-8">
            <h3 className="mb-1 font-pixel text-base leading-snug">
              {t("radar.title")}
            </h3>
            <p className="text-xs text-[var(--muted-foreground)] mb-4">
              {t("radar.description")}
            </p>
            <PersonalityRadar report={report} />
          </Card>

          <div className="flex flex-col items-center gap-2">
            {report.source === "fallback" && (
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("ready.templateNotice")}
              </p>
            )}
            <button
              type="button"
              disabled={regenerating}
              onClick={() => fetchReport(true)}
              className="px-btn px-btn-sm px-btn-ghost max-w-full disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${regenerating ? "motion-safe:animate-spin" : ""}`}
              />
              {regenerating ? t("loading.title") : t("ready.regenerate")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
