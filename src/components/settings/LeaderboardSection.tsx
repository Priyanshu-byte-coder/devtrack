"use client";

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
  return (
    <Widget
      id="settings-leaderboard"
      title="Public Leaderboard"
      controls={
        <Toggle
          name="leaderboard_opt_in"
          aria-label="Toggle Public Leaderboard"
          checked={settings.leaderboard_opt_in}
          onChange={(e) => onToggleLeaderboard(e.target.checked)}
          disabled={saving}
        />
      }
    >
      <p className="nd-note">
        Turning this on also makes your profile public, so your row on the
        leaderboard can link to it.
      </p>
      <LeaderboardPlaceSettings />
    </Widget>
  );
}
