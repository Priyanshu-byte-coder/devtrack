"use client";

import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { Toggle } from "@/components/settings/SettingsParts";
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
  const hq = useTranslations("hq.settings");

  return (
    <Widget
      id="settings-digest"
      title={t("weeklyDigestTitle")}
      controls={
        <Toggle
          name="weekly_digest_opt_in"
          aria-label={hq("digestToggle")}
          checked={settings.weekly_digest_opt_in}
          onChange={(e) => onToggleWeeklyDigest(e.target.checked)}
          disabled={saving}
        />
      }
    >
      <p className="nd-note">{t("weeklyDigestDescription")}</p>
    </Widget>
  );
}
