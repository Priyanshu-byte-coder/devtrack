"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { UserSettings } from "@/hooks/useUserSettings";

interface EmailDigestSectionProps {
  settings: UserSettings;
  onUpdateSettings: (updated: UserSettings) => void;
}

export default function EmailDigestSection({
  settings,
  onUpdateSettings,
}: EmailDigestSectionProps) {
  const t = useTranslations("settings");
  const [saving, setSaving] = useState(false);

  const handleToggleWeeklyDigest = async (value: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekly_digest_opt_in: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
      } else {
        console.error("Failed to update weekly digest setting");
      }
    } catch (error) {
      console.error("Error updating weekly digest setting:", error);
    } finally {
      setSaving(false);
    }
  };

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
              className="sr-only"
            />
            <div
              className={`block h-6 w-10 rounded-full transition-colors ${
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
