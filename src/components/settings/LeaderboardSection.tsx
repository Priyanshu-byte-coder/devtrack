"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { UserSettings } from "@/hooks/useUserSettings";

interface LeaderboardSectionProps {
  settings: UserSettings;
  onUpdateSettings: (updated: UserSettings) => void;
}

export default function LeaderboardSection({
  settings,
  onUpdateSettings,
}: LeaderboardSectionProps) {
  const [saving, setSaving] = useState(false);

  const handleToggleLeaderboard = async (value: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderboard_opt_in: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
      } else {
        console.error("Failed to update leaderboard setting");
      }
    } catch (error) {
      console.error("Error updating leaderboard setting:", error);
      toast.error("Failed to update leaderboard setting");
    } finally {
      setSaving(false);
    }
  };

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
              className="sr-only"
            />
            <div
              className={`block h-6 w-10 rounded-full transition-colors ${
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

      <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--control)] p-3">
        <p className="text-sm text-[var(--muted-foreground)]">
          Turning this on also enables your public profile so leaderboard rows
          can link to your DevTrack stats.
        </p>
      </div>
    </div>
  );
}
