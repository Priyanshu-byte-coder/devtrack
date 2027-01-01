"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";
import type { UserSettings } from "@/components/settings/types";

interface NotificationsSectionProps {
  settings: UserSettings;
  setSettings: Dispatch<SetStateAction<UserSettings | null>>;
  webhookUrl: string | null;
  setWebhookUrl: Dispatch<SetStateAction<string | null>>;
  webhookSaving: boolean;
  setWebhookSaving: Dispatch<SetStateAction<boolean>>;
}

/** Notifications: the webhook URL used for notifications. */
export default function NotificationsSection({
  settings,
  setSettings,
  webhookUrl,
  setWebhookUrl,
  webhookSaving,
  setWebhookSaving,
}: NotificationsSectionProps) {
  const t = useTranslations("settings");
  const common = useTranslations("common");

  async function save() {
    setWebhookSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhook_url: webhookUrl }),
      });

      if (res.ok) {
        setSettings(await res.json());
      } else {
        console.error("Failed to update webhook setting");
      }
    } catch (err) {
      console.error("Error updating webhook:", err);
    } finally {
      setWebhookSaving(false);
    }
  }

  return (
    <Widget id="settings-notifications" title={t("notificationsTitle")}>
      <div className="set-group">
        <Field
          label={t("webhookUrl")}
          htmlFor="settings-webhook-url"
          hint={t("notificationsDescription")}
        >
          <input
            id="settings-webhook-url"
            name="webhook_url"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={webhookUrl ?? ""}
            onChange={(e) => setWebhookUrl(e.target.value || null)}
            placeholder="https://hooks.slack.com/services/…"
          />
        </Field>

        <div className="nd-row">
          <button
            type="button"
            onClick={save}
            disabled={webhookSaving}
            className="nd-btn"
          >
            {webhookSaving ? common("saving") : common("save")}
          </button>
          <button
            type="button"
            onClick={() => setWebhookUrl(settings.webhook_url ?? null)}
            className="nd-btn nd-btn-alt"
          >
            {common("reset")}
          </button>
        </div>
      </div>
    </Widget>
  );
}
