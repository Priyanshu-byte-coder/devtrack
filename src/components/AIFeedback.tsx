"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ThumbsDown, ThumbsUp } from "lucide-react";

type Rating = "up" | "down";
type Reason = "inaccurate" | "too_generic" | "wrong_numbers" | "other";

const REASONS: Reason[] = [
  "inaccurate",
  "too_generic",
  "wrong_numbers",
  "other",
];

interface Props {
  feature: "ai_mentor_summary";
  /** Identifies the piece of output being rated. */
  outputKey: string;
  source: "ai" | "fallback";
  model?: string | null;
}

export function AIFeedback({ feature, outputKey, source, model }: Props) {
  const t = useTranslations("aiFeedback");
  const [rating, setRating] = useState<Rating | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function save(nextRating: Rating, nextReason: Reason | null) {
    const previous = { rating, reason };
    setRating(nextRating);
    setReason(nextReason);
    setFailed(false);
    setSaving(true);
    try {
      const res = await fetch("/api/ai-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feature,
          outputKey,
          source,
          model: model ?? null,
          rating: nextRating,
          reason: nextReason,
        }),
      });
      if (!res.ok) throw new Error("save failed");
    } catch {
      setRating(previous.rating);
      setReason(previous.reason);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const buttonClass = (active: boolean) =>
    `px-btn px-btn-sm ${active ? "" : "px-btn-ghost"}`;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
      <span>{t("question")}</span>
      {(["up", "down"] as const).map((value) => {
        const Icon = value === "up" ? ThumbsUp : ThumbsDown;
        return (
          <button
            key={value}
            type="button"
            className={buttonClass(rating === value)}
            aria-pressed={rating === value}
            aria-label={t(value)}
            disabled={saving}
            onClick={() => save(value, null)}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}

      {rating === "down" && (
        <div
          role="group"
          aria-label={t("reasonLabel")}
          className="flex flex-wrap gap-2"
        >
          {REASONS.map((value) => (
            <button
              key={value}
              type="button"
              className={buttonClass(reason === value)}
              aria-pressed={reason === value}
              disabled={saving}
              onClick={() => save("down", value)}
            >
              {t(`reasons.${value}`)}
            </button>
          ))}
        </div>
      )}

      <span role="status">
        {failed ? t("error") : rating && !saving ? t("saved") : ""}
      </span>
    </div>
  );
}
