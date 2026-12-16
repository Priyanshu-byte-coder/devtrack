"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";

type Props = {
  streak: number;
  onDismiss?: () => void;
};

export default function StreakMilestoneBanner({ streak, onDismiss }: Props) {
  const t = useTranslations("activity.streakMilestone");

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-4 flex items-center justify-between gap-3 border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-4 text-[var(--card-foreground)]"
    >
      <div>{t("celebration", { streak })}</div>

      <button
        type="button"
        onClick={() => onDismiss?.()}
        aria-label={t("dismiss")}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-[var(--accent)] text-[var(--card-foreground)] transition-colors hover:bg-[var(--control)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
