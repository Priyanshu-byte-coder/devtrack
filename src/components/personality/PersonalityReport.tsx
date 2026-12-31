"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { RefreshCw } from "lucide-react";
import PageHero from "@/components/nd/PageHero";
import { WidgetMessage } from "@/components/dashboard/Widget";
import MindStage from "@/components/dashboard/mind/MindStage";
import {
  mindScene,
  TRAITS,
  traitScores,
} from "@/components/dashboard/mind/traits";
import PersonalityCard from "@/components/PersonalityCard";
import PersonalityRadar from "@/components/PersonalityRadar";
import type { PersonalityReport as PersonalityReportData } from "@/lib/personality-analysis";
import { ShownError, shownMessage } from "@/lib/shown-error";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/mind/mind.css";

type Step = "idle" | "loading" | "ready" | "insufficient";

type Minimum = { commits: number; activeDays: number };

export default function PersonalityReport() {
  const t = useTranslations("personality");
  const locale = useLocale();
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
        throw new ShownError(
          retryAfter
            ? t("errors.rateLimitWithRetry", {
                minutes: Math.ceil(Number(retryAfter) / 60),
              })
            : t("errors.rateLimit")
        );
      }

      if (res.status === 401) throw new ShownError(t("errors.unauthorized"));

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ShownError(
          serverMessage(locale, body.error, t("errors.generateFailed"))
        );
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
      const message = shownMessage(err, t("errors.generateFailed"));
      setError(message);
      if (!hasExistingReport) {
        setStep("idle");
      }
      toast.error(message);
    } finally {
      setRegenerating(false);
    }
  }

  const thinking = step === "loading" || regenerating;
  const scores = useMemo(() => (report ? traitScores(report) : null), [report]);
  mindScene.useShare(thinking ? "thinking" : scores);

  return (
    <>
      <PageHero
        title={<span className="text-[var(--nav-c)]">{t("header.title")}</span>}
        stage={<MindStage />}
        className="dash-scene mind-hero"
      >
        {error && step !== "loading" && (
          <div role="alert">
            <WidgetMessage error>
              <b>{t("errors.errorPrefix")}</b> {error}
            </WidgetMessage>
          </div>
        )}

        {step === "idle" && (
          <>
            <h2 className="nd-h3">{t("initial.title")}</h2>
            <p className="max-w-md text-lg">{t("initial.description")}</p>
            <button
              type="button"
              onClick={() => fetchReport(false)}
              className="nd-btn"
            >
              {t("initial.generateButton")}
            </button>
          </>
        )}

        {step === "loading" && (
          <div role="status">
            <p className="nd-h3">{t("loading.title")}</p>
            <p className="mt-3 text-lg">{t("loading.subtitle")}</p>
          </div>
        )}

        {step === "insufficient" && minimum && (
          <>
            <h2 className="nd-h3">{t("insufficient.title")}</h2>
            <p className="max-w-md text-lg">
              {t("insufficient.description", {
                commits: minimum.commits,
                activeDays: minimum.activeDays,
              })}
            </p>
          </>
        )}

        {step === "ready" && scores && (
          <ul className="mind-traits">
            {TRAITS.map(({ key, color }, i) => (
              <li key={key} style={{ ["--tone" as string]: color }}>
                <b>{scores[i]}</b>
                {t(`radar.metrics.${key}`)}
              </li>
            ))}
          </ul>
        )}
      </PageHero>

      {step === "ready" && report && (
        <div className="mind-page">
          <PersonalityCard report={report} username={username} />

          <section className="min-w-0">
            <h2 className="nd-h3 mb-4">{t("radar.title")}</h2>
            <PersonalityRadar report={report} />
            {report.source === "fallback" && (
              <p className="nd-note mt-4">{t("ready.templateNotice")}</p>
            )}
            <button
              type="button"
              disabled={regenerating}
              onClick={() => fetchReport(true)}
              className="nd-btn nd-btn-alt mt-6"
              style={{ ["--line" as string]: "var(--nav-c)" }}
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-5 w-5 ${regenerating ? "motion-safe:animate-spin" : ""}`}
              />
              {regenerating ? t("loading.title") : t("ready.regenerate")}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
