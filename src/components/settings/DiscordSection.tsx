"use client";

import type { Dispatch, SetStateAction } from "react";
import { nativeSelectClass } from "@/components/ui/select";
import { useTranslations } from "next-intl";

interface DiscordSectionProps {
  discordWebhook: string;
  setDiscordWebhook: Dispatch<SetStateAction<string>>;
  timezone: string;
  setTimezone: Dispatch<SetStateAction<string>>;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  savingDiscord: boolean;
  testingDiscord: boolean;
  discordMutedUntil: string | null;
  muteDuration: number;
  setMuteDuration: Dispatch<SetStateAction<number>>;
  onSaveDiscord: () => void;
  onTestDiscord: () => void;
  onMuteDiscord: () => void;
  onUnmuteDiscord: () => void;
}

/** Discord: webhook, timezone, test notification and mute controls. */
export default function DiscordSection({
  discordWebhook,
  setDiscordWebhook,
  timezone,
  setTimezone,
  setIsDirty,
  savingDiscord,
  testingDiscord,
  discordMutedUntil,
  muteDuration,
  setMuteDuration,
  onSaveDiscord,
  onTestDiscord,
  onMuteDiscord,
  onUnmuteDiscord,
}: DiscordSectionProps) {
  const t = useTranslations("settings");
  const common = useTranslations("common");
  const handleSaveDiscord = onSaveDiscord;
  const handleTestDiscord = onTestDiscord;
  const handleMuteDiscord = onMuteDiscord;
  const handleUnmuteDiscord = onUnmuteDiscord;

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
            className={`${nativeSelectClass} w-full px-4 py-2 text-sm`}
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
                  className={`${nativeSelectClass} px-4 py-2 text-sm`}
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
