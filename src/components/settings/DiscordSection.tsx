"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { UserSettings } from "@/hooks/useUserSettings";

interface DiscordSectionProps {
  settings: UserSettings;
  onUpdateSettings: (updated: UserSettings) => void;
  isDirty: boolean;
  setIsDirty: (dirty: boolean) => void;
}

export default function DiscordSection({
  settings,
  onUpdateSettings,
  isDirty: _isDirty,
  setIsDirty,
}: DiscordSectionProps) {
  const t = useTranslations("settings");
  const common = useTranslations("common");

  const [discordWebhook, setDiscordWebhook] = useState(
    settings.discord_webhook_url || ""
  );
  const [timezone, setTimezone] = useState(settings.timezone || "UTC");
  const [savingDiscord, setSavingDiscord] = useState(false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [discordMutedUntil, setDiscordMutedUntil] = useState<string | null>(
    settings.discord_muted_until ?? null
  );
  const [muteDuration, setMuteDuration] = useState<number>(1);

  const handleSaveDiscord = async () => {
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discord_webhook_url: discordWebhook,
          timezone,
          discord_muted_until: discordMutedUntil,
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
        setIsDirty(false);
        toast.success(
          discordWebhook === ""
            ? "Discord Webhook removed"
            : "Discord settings saved successfully!"
        );
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || "Failed to update Discord settings");
      }
    } catch (error) {
      console.error("Error updating Discord settings:", error);
      toast.error("Failed to update Discord settings");
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleTestDiscord = async () => {
    if (!discordWebhook) {
      toast.error("Please enter a Webhook URL first");
      return;
    }
    setTestingDiscord(true);
    try {
      const res = await fetch("/api/user/settings/discord-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhookUrl: discordWebhook }),
      });
      if (res.ok) {
        toast.success("Test notification sent! Check your Discord server.");
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || "Failed to send test notification");
      }
    } catch (error) {
      console.error("Error sending test notification:", error);
      toast.error("Failed to send test notification");
    } finally {
      setTestingDiscord(false);
    }
  };

  const handleMuteDiscord = async () => {
    const mutedUntil = new Date();
    mutedUntil.setDate(mutedUntil.getDate() + muteDuration);
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discord_muted_until: mutedUntil.toISOString() }),
      });
      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
        setDiscordMutedUntil(updated.discord_muted_until);
        setIsDirty(false);
        toast.success(
          "Discord notifications muted for " +
            muteDuration +
            " " +
            (muteDuration === 1 ? "day" : "days")
        );
      } else {
        const err = await res.json();
        toast.error(err.error || "Failed to mute notifications");
      }
    } catch (_err) {
      console.error("mute error", _err);
      toast.error("Failed to mute notifications");
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleUnmuteDiscord = async () => {
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discord_muted_until: null }),
      });
      const updated = await res.json();
      if (!res.ok) {
        toast.error(updated.error || "Failed to unmute notifications");
        return;
      }
      onUpdateSettings(updated);
      setDiscordMutedUntil(null);
      setIsDirty(false);
      toast.success("Discord notifications unmuted");
    } catch (_err) {
      console.error("unmute error", _err);
      toast.error("Failed to unmute notifications");
    } finally {
      setSavingDiscord(false);
    }
  };

  return (
    <div
      id="settings-discord"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between mb-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("discordTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("discordDescription")}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label
            htmlFor="discord-webhook"
            className="block text-sm font-medium text-[var(--card-foreground)] mb-1"
          >
            {t("webhookUrl")}
          </label>
          <div className="flex gap-2">
            <input
              id="discord-webhook"
              name="discord_webhook"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("webhookUrl")}
              value={discordWebhook}
              onChange={(e) => {
                setDiscordWebhook(e.target.value);
                setIsDirty(true);
              }}
              placeholder="https://discord.com/api/webhooks/…"
              className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="timezone-select"
            className="block text-sm font-medium text-[var(--card-foreground)] mb-1"
          >
            {t("timezoneLabel")}
          </label>
          <select
            id="timezone-select"
            name="timezone"
            value={timezone}
            onChange={(e) => {
              setTimezone(e.target.value);
              setIsDirty(true);
            }}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <option value="UTC">UTC</option>
            <option value="America/New_York">Eastern Time (ET)</option>
            <option value="America/Chicago">Central Time (CT)</option>
            <option value="America/Denver">Mountain Time (MT)</option>
            <option value="America/Los_Angeles">Pacific Time (PT)</option>
            <option value="Europe/London">London (GMT/BST)</option>
            <option value="Europe/Paris">Central European Time (CET)</option>
            <option value="Asia/Kolkata">India Standard Time (IST)</option>
            <option value="Asia/Tokyo">Japan Standard Time (JST)</option>
            <option value="Australia/Sydney">
              Australian Eastern Time (AET)
            </option>
            {/* Additional common timezones */}
            <option value="America/Sao_Paulo">Brasilia Time (BRT)</option>
            <option value="Asia/Dubai">Gulf Standard Time (GST)</option>
            <option value="Asia/Singapore">
              Singapore Standard Time (SGT)
            </option>
          </select>
        </div>

        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={handleSaveDiscord}
            disabled={savingDiscord}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {savingDiscord ? common("saving") : t("saveDiscord")}
          </button>
          <button
            type="button"
            onClick={handleTestDiscord}
            disabled={testingDiscord || !discordWebhook}
            className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--control)] text-[var(--card-foreground)] text-sm font-medium hover:bg-[var(--card-muted)] transition-colors disabled:opacity-60"
          >
            {testingDiscord ? t("testing") : t("testNotification")}
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">
          Leave Webhook URL blank and click Save to unlink Discord.
        </p>

        {discordWebhook && (
          <div className="border-t border-border/60 pt-4 mt-4">
            <h3 className="text-sm font-semibold text-[var(--card-foreground)] mb-3">
              {t("muteNotifications")}
            </h3>
            {discordMutedUntil &&
            new Date(discordMutedUntil).getTime() > Date.now() ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--control)] p-4">
                <p className="text-sm text-[var(--card-foreground)] mb-3">
                  Muted until{" "}
                  <span className="font-semibold">
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "long",
                      timeStyle: "short",
                    }).format(new Date(discordMutedUntil))}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={handleUnmuteDiscord}
                  disabled={savingDiscord}
                  className="px-4 py-2 rounded-lg border border-[var(--destructive-muted-border)] text-[var(--destructive)] text-sm font-medium hover:bg-[var(--destructive-muted)] transition-colors disabled:opacity-60"
                >
                  {savingDiscord ? common("saving") : t("unmuteNow")}
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                <select
                  id="discord-mute-duration"
                  name="discord_mute_duration"
                  aria-label="Discord mute duration"
                  value={muteDuration}
                  onChange={(e) => setMuteDuration(Number(e.target.value))}
                  className="rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <option value={1}>1 day</option>
                  <option value={3}>3 days</option>
                  <option value={7}>7 days</option>
                </select>
                <button
                  type="button"
                  onClick={handleMuteDiscord}
                  disabled={savingDiscord}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  {savingDiscord ? common("saving") : t("muteNotifications")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
