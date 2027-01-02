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
      className="mb-8 flex items-center justify-between gap-4 bg-[var(--c-gold)] py-3 pl-5 pr-2 text-lg font-semibold text-[#05070f]"
    >
      <p>{t("celebration", { streak })}</p>
      <button
        type="button"
        onClick={() => onDismiss?.()}
        aria-label={t("dismiss")}
        className="dash-close"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
