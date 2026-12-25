"use client";

import LeaderboardPlaceSettings from "@/components/settings/LeaderboardPlaceSettings";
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
  const handleToggleLeaderboard = onToggleLeaderboard;

  return (
    <div
      id="settings-leaderboard"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            Public Leaderboard
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Appear on the public leaderboard for streaks, commits, and pull
            requests.
          </p>
        </div>

        <label className="flex items-center cursor-pointer select-none">
          <span className="sr-only">Toggle setting</span>
          <div className="relative">
            <input
              type="checkbox"
              name="leaderboard_opt_in"
              checked={settings.leaderboard_opt_in}
              aria-label="Toggle Public Leaderboard"
              onChange={(e) => handleToggleLeaderboard(e.target.checked)}
              disabled={saving}
              className="peer sr-only"
            />
            <div
              className={`block h-6 w-10 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus-ring)] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[var(--card)] peer-disabled:opacity-60 ${
                settings.leaderboard_opt_in
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--control)]"
              }`}
            />
            <div
              className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                settings.leaderboard_opt_in ? "translate-x-4" : ""
              }`}
            />
          </div>
        </label>
      </div>

      <div className="mt-4 border border-[var(--border)] bg-[var(--control)] p-3">
        <p className="text-sm text-[var(--muted-foreground)]">
          Turning this on also enables your public profile so leaderboard rows
          can link to your DevTrack stats.
        </p>
      </div>

      <div className="mt-6 border-t-4 border-dotted border-[var(--border)] pt-6">
        <LeaderboardPlaceSettings />
      </div>
    </div>
  );
}
