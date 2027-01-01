"use client";

import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import LeaderboardPlaceSettings from "@/components/settings/LeaderboardPlaceSettings";
import { Toggle } from "@/components/settings/SettingsParts";
import type { UserSettings } from "@/components/settings/types";

interface LeaderboardSectionProps {
  settings: UserSettings;
  saving: boolean;
  onToggleLeaderboard: (value: boolean) => void;
}

/** Public leaderboard opt-in and the leaderboard place settings. */
export default function LeaderboardSection({
  settings,
  saving,
  onToggleLeaderboard,
}: LeaderboardSectionProps) {
  const t = useTranslations("hq.settings.leaderboard");

  return (
    <Widget
      id="settings-leaderboard"
      title={t("title")}
      controls={
        <Toggle
          name="leaderboard_opt_in"
          aria-label={t("toggle")}
          checked={settings.leaderboard_opt_in}
          onChange={(e) => onToggleLeaderboard(e.target.checked)}
          disabled={saving}
        />
      }
    >
      <p className="nd-note">{t("note")}</p>
      <LeaderboardPlaceSettings />
    </Widget>
  );
}
