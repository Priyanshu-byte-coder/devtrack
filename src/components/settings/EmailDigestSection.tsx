"use client";

import { useTranslations } from "next-intl";
import type { UserSettings } from "@/components/settings/types";

interface EmailDigestSectionProps {
  settings: UserSettings;
  saving: boolean;
  onToggleWeeklyDigest: (value: boolean) => void;
}

/** Weekly email digest opt-in. */
export default function EmailDigestSection({
  settings,
  saving,
  onToggleWeeklyDigest,
}: EmailDigestSectionProps) {
  const t = useTranslations("settings");
  const handleToggleWeeklyDigest = onToggleWeeklyDigest;

  return (
    <div
      id="settings-digest"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("weeklyDigestTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("weeklyDigestDescription")}
          </p>
        </div>

        <label className="flex items-center cursor-pointer select-none">
          <span className="sr-only">Toggle setting</span>
          <div className="relative">
            <input
              type="checkbox"
              name="weekly_digest_opt_in"
              checked={settings.weekly_digest_opt_in}
              aria-label="Toggle Weekly Email Digest"
              onChange={(e) => handleToggleWeeklyDigest(e.target.checked)}
              disabled={saving}
              className="peer sr-only"
            />
            <div
              className={`block h-6 w-10 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus-ring)] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[var(--card)] peer-disabled:opacity-60 ${
                settings.weekly_digest_opt_in
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--control)]"
              }`}
            />
            <div
              className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                settings.weekly_digest_opt_in ? "translate-x-4" : ""
              }`}
            />
          </div>
        </label>
      </div>
    </div>
  );
}
