"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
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

  return (
    <div
      id="settings-notifications"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("notificationsTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("notificationsDescription")}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <label
          htmlFor="settings-webhook-url"
          className="text-sm font-medium text-[var(--card-foreground)]"
        >
          {t("webhookUrl")}
        </label>
        <input
          id="settings-webhook-url"
          name="webhook_url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-label={t("webhookUrl")}
          value={webhookUrl ?? ""}
          onChange={(e) => setWebhookUrl(e.target.value || null)}
          placeholder="https://hooks.slack.com/services/… or https://discord.com/api/webhooks/…"
          className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        />

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={async () => {
              if (!settings) return;
              setWebhookSaving(true);
              try {
                const res = await fetch("/api/user/settings", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ webhook_url: webhookUrl }),
                });

                if (res.ok) {
                  const updated = await res.json();
                  setSettings(updated);
                } else {
                  console.error("Failed to update webhook setting");
                }
              } catch (err) {
                console.error("Error updating webhook:", err);
              } finally {
                setWebhookSaving(false);
              }
            }}
            disabled={webhookSaving}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {webhookSaving ? common("saving") : common("save")}
          </button>

          <button
            type="button"
            onClick={() => {
              setWebhookUrl(settings?.webhook_url ?? null);
            }}
            className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)]"
          >
            {common("reset")}
          </button>
        </div>
      </div>
    </div>
  );
}
