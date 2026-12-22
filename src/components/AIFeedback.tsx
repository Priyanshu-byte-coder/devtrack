"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import {
  AI_FEEDBACK_REASONS,
  type AiFeedbackFeature,
  type AiFeedbackReason,
  type AiFeedbackSource,
} from "@/lib/ai-feedback";

interface AIFeedbackProps {
  feature: AiFeedbackFeature;
  /**
   * Identifies the rated output (e.g. the summary's day identifier). The
   * output text itself is never sent. Re-rating the same outputKey updates
   * the existing row server-side.
   */
  outputKey: string;
  source: AiFeedbackSource;
  model?: string | null;
}

type SubmissionState = "idle" | "saving" | "saved" | "error";

const buttonClasses =
  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1 disabled:opacity-60";
const idleClasses =
  "border-purple-500/30 text-[var(--muted-foreground)] hover:text-[var(--card-foreground)] hover:border-purple-500/60";
const selectedClasses =
  "border-purple-500 bg-purple-500/15 text-[var(--card-foreground)]";

/**
 * "Was this helpful?" control for an AI output (#4378).
 *
 * Thumbs up saves immediately. Thumbs down saves too, then reveals optional
 * reason choices; picking one re-saves with the reason (the API upserts, so
 * this updates the same row). Buttons are real <button>s with aria-pressed,
 * so the control is fully keyboard operable.
 */
export function AIFeedback({
  feature,
  outputKey,
  source,
  model = null,
}: AIFeedbackProps) {
  const t = useTranslations("aiFeedback");
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [reason, setReason] = useState<AiFeedbackReason | null>(null);
  const [state, setState] = useState<SubmissionState>("idle");

  async function submit(
    nextHelpful: boolean,
    nextReason: AiFeedbackReason | null
  ) {
    const previous = { helpful, reason };
    setHelpful(nextHelpful);
    setReason(nextReason);
    setState("saving");
    try {
      const response = await fetch("/api/ai-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feature,
          outputKey,
          helpful: nextHelpful,
          reason: nextHelpful ? null : nextReason,
          source,
          model,
        }),
      });
      if (!response.ok) throw new Error("Feedback request failed");
      setState("saved");
    } catch {
      // Roll back to the last saved rating so the UI never claims a rating
      // the server did not record.
      setHelpful(previous.helpful);
      setReason(previous.reason);
      setState("error");
    }
  }

  return (
    <div className="mt-3 border-t border-purple-500/20 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--muted-foreground)]">
          {t("prompt")}
        </span>
        <button
          type="button"
          aria-pressed={helpful === true}
          aria-label={t("helpful")}
          disabled={state === "saving"}
          onClick={() => void submit(true, null)}
          className={`${buttonClasses} ${helpful === true ? selectedClasses : idleClasses}`}
        >
          <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
          {t("helpful")}
        </button>
        <button
          type="button"
          aria-pressed={helpful === false}
          aria-label={t("notHelpful")}
          disabled={state === "saving"}
          onClick={() => void submit(false, reason)}
          className={`${buttonClasses} ${helpful === false ? selectedClasses : idleClasses}`}
        >
          <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
          {t("notHelpful")}
        </button>
        <span role="status" aria-live="polite" className="text-xs">
          {state === "saved" && (
            <span className="text-[var(--muted-foreground)]">
              {t("thanks")}
            </span>
          )}
          {state === "error" && (
            <span className="text-[var(--destructive)]">{t("error")}</span>
          )}
        </span>
      </div>

      {helpful === false && (
        <fieldset className="mt-2">
          <legend className="text-xs text-[var(--muted-foreground)]">
            {t("reasonPrompt")}
          </legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {AI_FEEDBACK_REASONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={reason === option}
                disabled={state === "saving"}
                onClick={() => void submit(false, option)}
                className={`${buttonClasses} ${reason === option ? selectedClasses : idleClasses}`}
              >
                {t(`reasons.${option}`)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
