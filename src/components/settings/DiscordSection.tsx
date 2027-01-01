"use client";

import type { Dispatch, SetStateAction } from "react";
import { useLocale, useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";

const ZONES = [
  ["America/New_York", "newYork"],
  ["America/Chicago", "chicago"],
  ["America/Denver", "denver"],
  ["America/Los_Angeles", "losAngeles"],
  ["Europe/London", "london"],
  ["Europe/Paris", "paris"],
  ["Asia/Kolkata", "kolkata"],
  ["Asia/Tokyo", "tokyo"],
  ["Australia/Sydney", "sydney"],
  ["America/Sao_Paulo", "saoPaulo"],
  ["Asia/Dubai", "dubai"],
  ["Asia/Singapore", "singapore"],
] as const;

const MUTE_DAYS = [1, 3, 7];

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
  const hq = useTranslations("hq.settings.discord");
  const common = useTranslations("common");
  const locale = useLocale();
  const muted =
    discordMutedUntil && new Date(discordMutedUntil).getTime() > Date.now();

  return (
    <Widget id="settings-discord" title={t("discordTitle")}>
      <div className="set-group">
        <div className="set-fields">
          <Field
            label={t("webhookUrl")}
            htmlFor="discord-webhook"
            hint={discordWebhook ? hq("unlinkHint") : t("discordDescription")}
          >
            <input
              id="discord-webhook"
              name="discord_webhook"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={discordWebhook}
              onChange={(e) => {
                setDiscordWebhook(e.target.value);
                setIsDirty(true);
              }}
              placeholder="https://discord.com/api/webhooks/…"
            />
          </Field>

          <Field label={t("timezoneLabel")} htmlFor="timezone-select">
            <select
              id="timezone-select"
              name="timezone"
              value={timezone}
              onChange={(e) => {
                setTimezone(e.target.value);
                setIsDirty(true);
              }}
            >
              <option value="UTC">UTC</option>
              {ZONES.map(([zone, name]) => (
                <option key={zone} value={zone}>
                  {hq(`zones.${name}`)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="nd-row">
          <button
            type="button"
            onClick={onSaveDiscord}
            disabled={savingDiscord}
            className="nd-btn"
          >
            {savingDiscord ? common("saving") : t("saveDiscord")}
          </button>
          <button
            type="button"
            onClick={onTestDiscord}
            disabled={testingDiscord || !discordWebhook}
            className="nd-btn nd-btn-alt"
          >
            {testingDiscord ? t("testing") : t("testNotification")}
          </button>
        </div>
      </div>

      {discordWebhook && (
        <div className="set-group">
          <h3 className="nd-h3">{t("muteNotifications")}</h3>
          <div className="nd-row">
            {muted ? (
              <>
                <p>
                  {hq.rich("mutedUntil", {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: "long",
                      timeStyle: "short",
                    }).format(new Date(discordMutedUntil)),
                    b: (text) => <b>{text}</b>,
                  })}
                </p>
                <button
                  type="button"
                  onClick={onUnmuteDiscord}
                  disabled={savingDiscord}
                  className="nd-btn nd-btn-alt"
                >
                  {savingDiscord ? common("saving") : t("unmuteNow")}
                </button>
              </>
            ) : (
              <>
                <span className="nd-line nd-chip dash-select">
                  <select
                    id="discord-mute-duration"
                    name="discord_mute_duration"
                    aria-label={hq("muteDuration")}
                    value={muteDuration}
                    onChange={(e) => setMuteDuration(Number(e.target.value))}
                  >
                    {MUTE_DAYS.map((count) => (
                      <option key={count} value={count}>
                        {hq("days", { count })}
                      </option>
                    ))}
                  </select>
                </span>
                <button
                  type="button"
                  onClick={onMuteDiscord}
                  disabled={savingDiscord}
                  className="nd-btn nd-btn-alt"
                >
                  {savingDiscord ? common("saving") : t("muteNotifications")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Widget>
  );
}
