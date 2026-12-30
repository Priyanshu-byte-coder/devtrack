"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";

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
  const muted =
    discordMutedUntil && new Date(discordMutedUntil).getTime() > Date.now();

  return (
    <Widget id="settings-discord" title={t("discordTitle")}>
      <div className="set-group">
        <div className="set-fields">
          <Field
            label={t("webhookUrl")}
            htmlFor="discord-webhook"
            hint={
              discordWebhook
                ? "Clear this and save to unlink Discord."
                : t("discordDescription")
            }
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
              <option value="America/Sao_Paulo">Brasilia Time (BRT)</option>
              <option value="Asia/Dubai">Gulf Standard Time (GST)</option>
              <option value="Asia/Singapore">
                Singapore Standard Time (SGT)
              </option>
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
                  Muted until{" "}
                  <b>
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "long",
                      timeStyle: "short",
                    }).format(new Date(discordMutedUntil))}
                  </b>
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
                    aria-label="Discord mute duration"
                    value={muteDuration}
                    onChange={(e) => setMuteDuration(Number(e.target.value))}
                  >
                    <option value={1}>1 day</option>
                    <option value={3}>3 days</option>
                    <option value={7}>7 days</option>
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
