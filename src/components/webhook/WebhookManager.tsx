"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Eye, Power, Trash2 } from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import {
  CheckRow,
  Field,
  SettingRow,
} from "@/components/settings/SettingsParts";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { ShownError, shownMessage } from "@/lib/shown-error";

interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  events: string[];
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

interface WebhookDelivery {
  id: string;
  event: string;
  status_code: number | null;
  success: boolean;
  error_message: string | null;
  delivered_at: string;
}

const DEFAULT_CONTENT_TYPE = "application/json";
const CONTENT_TYPES = [
  DEFAULT_CONTENT_TYPE,
  "application/x-www-form-urlencoded",
];

export default function WebhookManager() {
  const t = useTranslations("settings.webhooks");
  const hq = useTranslations("hq");
  const locale = useLocale();
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creatingError, setCreatingError] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const [formName, setFormName] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formEvents, setFormEvents] = useState<string[]>([]);
  const [formContentType, setFormContentType] = useState("application/json");
  const [formSecretToken, setFormSecretToken] = useState("");
  const { copy: copyText, isCopied } = useCopyToClipboard();

  // The webhook opened last. Replies for any other one are out of date, and the
  // panel only acts on the webhook whose details it shows.
  const openDetailsId = useRef<string | null>(null);
  const [webhookDetails, setWebhookDetails] = useState<{
    config: WebhookConfig;
    deliveries: WebhookDelivery[];
  } | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingRotateId, setPendingRotateId] = useState<string | null>(null);

  const availableEvents = useMemo(
    () => [
      {
        value: "streak.milestone_reached",
        label: t("events.streakMilestoneReached.label"),
        group: "Activity Alerts",
        description: t("events.streakMilestoneReached.description"),
      },
      {
        value: "goal.completed",
        label: t("events.goalCompleted.label"),
        group: "Activity Alerts",
        description: t("events.goalCompleted.description"),
      },
      {
        value: "weekly_summary.ready",
        label: t("events.weeklySummaryReady.label"),
        group: "Activity Alerts",
        description: t("events.weeklySummaryReady.description"),
      },
      {
        value: "goal.created",
        label: t("events.goalCreated.label"),
        group: "Goals",
        description: t("events.goalCreated.description"),
      },
      {
        value: "streak.milestone",
        label: t("events.streakMilestoneLegacy.label"),
        group: "Streaks",
        description: t("events.streakMilestoneLegacy.description"),
      },
      {
        value: "daily.summary",
        label: t("events.dailySummary.label"),
        group: "Summaries",
        description: t("events.dailySummary.description"),
      },
      {
        value: "weekly.summary",
        label: t("events.weeklySummaryLegacy.label"),
        group: "Summaries",
        description: t("events.weeklySummaryLegacy.description"),
      },
      {
        value: "metrics.updated",
        label: t("events.metricsUpdated.label"),
        group: "Metrics",
        description: t("events.metricsUpdated.description"),
      },
    ],
    [t]
  );

  const loadWebhooks = useCallback(async () => {
    try {
      const res = await fetch("/api/webhooks/custom");
      if (!res.ok) throw new Error("Failed to load webhooks");
      const data = await res.json();
      setWebhooks(data.webhooks || []);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    loadWebhooks().finally(() => setLoading(false));
  }, [loadWebhooks]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreatingError(null);
    setNewSecret(null);

    try {
      const res = await fetch("/api/webhooks/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formName,
          url: formUrl,
          events: formEvents,
          content_type: formContentType,
          ...(formSecretToken.trim()
            ? { secret_token: formSecretToken.trim() }
            : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new ShownError(
          serverMessage(locale, data.error, t("createFailed"))
        );
      }

      setNewSecret(data.secretKey);
      setFormName("");
      setFormUrl("");
      setFormEvents([]);
      setFormContentType("application/json");
      setFormSecretToken("");
      setShowCreateForm(false);
      await loadWebhooks();
    } catch (err) {
      setCreatingError(shownMessage(err, t("createFailed")));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    setPendingDeleteId(null);

    try {
      const res = await fetch(`/api/webhooks/custom/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete webhook");
      if (openDetailsId.current === id) closeDetails();
      await loadWebhooks();
    } catch {
      console.error("Failed to delete webhook");
      toast.error(t("deleteFailed"));
    }
  }

  async function handleToggleEnabled(id: string, currentEnabled: boolean) {
    try {
      const res = await fetch(`/api/webhooks/custom/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_enabled: !currentEnabled }),
      });

      if (!res.ok) throw new Error("Failed to toggle webhook");
      const updated = await res.json();
      setWebhookDetails((current) =>
        current?.config.id === id
          ? { ...current, config: updated.webhook }
          : current
      );
      await loadWebhooks();
    } catch {
      console.error("Failed to toggle webhook");
      toast.error(t("updateFailed"));
    }
  }

  function closeDetails() {
    openDetailsId.current = null;
    setWebhookDetails(null);
    setDetailsLoading(false);
  }

  async function viewDetails(id: string) {
    openDetailsId.current = id;
    setTestResult(null);
    await loadDetails(id);
  }

  /** Loads the details of the open webhook; does nothing for any other. */
  async function loadDetails(id: string) {
    if (openDetailsId.current !== id) return;
    setDetailsLoading(true);

    try {
      const res = await fetch(`/api/webhooks/custom/${id}`);
      if (!res.ok) throw new Error("Failed to load webhook details");
      const data = await res.json();
      if (openDetailsId.current !== id) return;
      setWebhookDetails({
        config: data.webhook,
        deliveries: data.recentDeliveries ?? [],
      });
      setDetailsLoading(false);
    } catch {
      if (openDetailsId.current !== id) return;
      closeDetails();
      toast.error(t("detailsFailed"));
    }
  }

  async function handleTest(id: string) {
    setTestingId(id);
    setTestResult(null);

    try {
      const res = await fetch(`/api/webhooks/custom/${id}/test`, {
        method: "POST",
      });

      const data = await res.json();
      setTestResult({
        success: data.success,
        message: data.success
          ? t("testSuccess")
          : // Without a status the host never answered, and the error is the
            // server's own "fetch failed".
            typeof data.statusCode === "number"
            ? hq("webhookFailedStatus", { status: data.statusCode })
            : t("testFailed"),
      });

      void loadDetails(id);
    } catch {
      setTestResult({
        success: false,
        message: t("testFailed"),
      });
    } finally {
      setTestingId(null);
    }
  }

  async function handleRotateSecret(id: string) {
    setPendingRotateId(null);

    try {
      const res = await fetch(`/api/webhooks/custom/${id}/rotate-secret`, {
        method: "POST",
      });

      if (!res.ok) throw new Error("Failed to rotate secret");
      const data = await res.json();
      setNewSecret(data.secretKey);
      void loadDetails(id);
    } catch {
      console.error("Failed to rotate secret");
      toast.error(t("rotateFailed"));
    }
  }

  function toggleEvent(event: string) {
    setFormEvents((current) =>
      current.includes(event)
        ? current.filter((e) => e !== event)
        : [...current, event]
    );
  }

  async function copySecret(secret: string) {
    if (!(await copyText(secret))) {
      toast.error(t("copySecretFailed"));
    }
  }

  function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function getEventLabel(eventValue: string): string {
    return (
      availableEvents.find((e) => e.value === eventValue)?.label || eventValue
    );
  }

  if (loading) {
    return (
      <Widget id="settings-webhooks" title={t("title")} busy>
        <div className="dash-wait h-40" />
      </Widget>
    );
  }

  const activityAlertEvents = availableEvents.filter(
    (e) => e.group === "Activity Alerts"
  );
  const otherEvents = availableEvents.filter(
    (e) => e.group !== "Activity Alerts"
  );
  const eventChecks = (events: typeof availableEvents) => (
    <div className="set-checks">
      {events.map((event) => (
        <CheckRow
          key={event.value}
          name="events"
          value={event.value}
          label={event.label}
          note={event.description}
          checked={formEvents.includes(event.value)}
          onChange={() => toggleEvent(event.value)}
          disabled={creating}
        />
      ))}
    </div>
  );

  return (
    <Widget
      id="settings-webhooks"
      title={t("title")}
      controls={
        <button
          type="button"
          onClick={() => {
            setShowCreateForm(!showCreateForm);
            setNewSecret(null);
            setCreatingError(null);
          }}
          className="nd-btn nd-btn-alt"
        >
          {showCreateForm ? t("cancel") : t("addWebhook")}
        </button>
      }
    >
      {newSecret && (
        <div
          className="nd-panel set-group mb-10"
          style={{ ["--line" as string]: "var(--c-green)" }}
        >
          <p className="nd-title">{t("createdTitle")}</p>
          <p>
            {t.rich("createdHint", {
              code: (chunks) => <code className="break-all">{chunks}</code>,
            })}
          </p>
          <div className="set-code">
            <code>{newSecret}</code>
            <button
              type="button"
              onClick={() => copySecret(newSecret)}
              className="nd-btn"
            >
              <CopyFeedback
                copied={isCopied()}
                label={t("copy")}
                copiedLabel={hq("copied")}
                copiedClassName=""
              />
            </button>
          </div>
        </div>
      )}

      {showCreateForm && (
        <form onSubmit={handleCreate} className="set-group mb-12">
          <div className="set-fields">
            <Field label={t("nameLabel")} htmlFor="webhook-name">
              <input
                id="webhook-name"
                name="name"
                type="text"
                autoComplete="off"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={t("namePlaceholder")}
                required
                disabled={creating}
              />
            </Field>

            <Field label={t("urlLabel")} htmlFor="webhook-url">
              <input
                id="webhook-url"
                name="url"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://your-server.com/webhook"
                required
                disabled={creating}
              />
            </Field>

            <Field label={t("contentTypeLabel")} htmlFor="webhook-content-type">
              <select
                id="webhook-content-type"
                name="contentType"
                value={formContentType}
                onChange={(e) => setFormContentType(e.target.value)}
                disabled={creating}
              >
                {CONTENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type === DEFAULT_CONTENT_TYPE
                      ? t("contentTypeDefault", { type })
                      : type}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t.rich("secretTokenLabel", {
                optional: (chunks) => (
                  <span className="font-normal text-[var(--muted-foreground)]">
                    {chunks}
                  </span>
                ),
              })}
              htmlFor="webhook-secret-token"
              hint={t.rich("secretTokenHint", {
                code: (chunks) => <code className="break-all">{chunks}</code>,
              })}
            >
              <input
                id="webhook-secret-token"
                name="secretToken"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={formSecretToken}
                onChange={(e) => setFormSecretToken(e.target.value)}
                placeholder={t("secretTokenPlaceholder")}
                disabled={creating}
              />
            </Field>
          </div>

          <h3 className="nd-h3 mt-6">{t("eventsLabel")}</h3>
          <fieldset>
            <legend className="dash-ink mb-2 text-[17px] font-semibold [--ink:var(--c-gold)]">
              {t("activityAlerts")}
            </legend>
            {eventChecks(activityAlertEvents)}
          </fieldset>
          <fieldset>
            <legend className="dash-ink mb-2 text-[17px] font-semibold [--ink:var(--c-cyan)]">
              {t("otherEvents")}
            </legend>
            {eventChecks(otherEvents)}
          </fieldset>

          {creatingError && (
            <p role="alert" className="set-result" data-error>
              {creatingError}
            </p>
          )}

          <button
            type="submit"
            disabled={creating || formEvents.length === 0}
            className="nd-btn"
          >
            {creating ? t("creating") : t("createWebhook")}
          </button>
        </form>
      )}

      {loadFailed ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={() => void loadWebhooks()}
              className="nd-btn nd-btn-alt"
            >
              {t("tryAgain")}
            </button>
          }
        >
          <p role="alert">{t("loadFailed")}</p>
        </WidgetMessage>
      ) : webhooks.length === 0 ? (
        <WidgetMessage>
          <p>{t("empty")}</p>
          <p className="nd-note mt-2">{t("description")}</p>
        </WidgetMessage>
      ) : (
        <ul>
          {webhooks.map((webhook) => {
            const switchLabel = webhook.is_enabled
              ? t("disableWebhook")
              : t("enableWebhook");
            return (
              <li key={webhook.id}>
                <SettingRow
                  title={
                    <h3 className="text-lg font-bold">
                      {webhook.name}
                      {!webhook.is_enabled && (
                        <span className="dash-ink ml-3 text-base font-semibold [--ink:var(--c-red)]">
                          {t("disabled")}
                        </span>
                      )}
                    </h3>
                  }
                  note={
                    <>
                      <span className="block break-all">{webhook.url}</span>
                      <span className="mt-1 block text-[var(--foreground)]">
                        {webhook.events.map(getEventLabel).join(", ")}
                      </span>
                    </>
                  }
                >
                  <div className="nd-row">
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleEnabled(webhook.id, webhook.is_enabled)
                      }
                      title={switchLabel}
                      aria-label={switchLabel}
                      className="dash-key nd-line"
                      style={{
                        ["--line" as string]: webhook.is_enabled
                          ? "var(--c-green)"
                          : "#8790b5",
                      }}
                    >
                      <Power aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => viewDetails(webhook.id)}
                      title={t("viewDetails")}
                      aria-label={t("viewDetails")}
                      className="dash-key nd-line"
                    >
                      <Eye aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(webhook.id)}
                      title={t("deleteWebhook")}
                      aria-label={t("deleteWebhook")}
                      className="dash-key nd-line"
                      style={{ ["--line" as string]: "var(--c-red)" }}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTest(webhook.id)}
                      disabled={testingId === webhook.id}
                      title={t("sendTestPayload")}
                      className="nd-line nd-chip"
                    >
                      {testingId === webhook.id ? t("testing") : t("test")}
                    </button>
                  </div>
                </SettingRow>
              </li>
            );
          })}
        </ul>
      )}

      {testResult && (
        <p
          role="status"
          data-error={!testResult.success || undefined}
          className="set-result mt-6"
        >
          {testResult.message}
        </p>
      )}

      {detailsLoading && <div className="dash-wait mt-8 h-32" />}

      {webhookDetails && !detailsLoading && (
        <div className="set-group mt-12">
          <h3 className="nd-h3">
            {t("detailsTitle", { name: webhookDetails.config.name })}
          </h3>

          <div className="nd-row">
            <button
              type="button"
              onClick={() => handleTest(webhookDetails.config.id)}
              disabled={testingId === webhookDetails.config.id}
              className="nd-btn nd-btn-alt"
            >
              {testingId === webhookDetails.config.id
                ? t("sending")
                : t("sendTest")}
            </button>
            <button
              type="button"
              onClick={() => setPendingRotateId(webhookDetails.config.id)}
              className="nd-btn nd-btn-alt"
              style={{ ["--line" as string]: "var(--c-gold)" }}
            >
              {t("rotateSecret")}
            </button>
          </div>

          {webhookDetails.deliveries.length > 0 ? (
            <div>
              <h4 className="text-lg font-semibold">{t("recentDeliveries")}</h4>
              <ul className="mt-2 max-h-72 overflow-y-auto">
                {webhookDetails.deliveries.map((delivery) => (
                  <li
                    key={delivery.id}
                    className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3 pr-3"
                  >
                    <b
                      className={
                        delivery.success
                          ? "!text-[var(--success)]"
                          : "!text-[var(--destructive)]"
                      }
                    >
                      {delivery.status_code || t("deliveryError")}
                    </b>
                    <span className="min-w-0 flex-1 basis-48">
                      {getEventLabel(delivery.event)}
                    </span>
                    <span className="nd-note">
                      {formatDate(delivery.delivered_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="nd-note">{t("noDeliveries")}</p>
          )}
        </div>
      )}
      <ConfirmModal
        isOpen={pendingDeleteId !== null}
        title={t("deleteDialog.title")}
        message={t("deleteDialog.message")}
        confirmLabel={t("deleteDialog.confirm")}
        cancelLabel={t("deleteDialog.cancel")}
        confirmVariant="destructive"
        onConfirm={() => {
          if (pendingDeleteId) handleDelete(pendingDeleteId);
        }}
        onCancel={() => setPendingDeleteId(null)}
      />
      <ConfirmModal
        isOpen={pendingRotateId !== null}
        title={t("rotateDialog.title")}
        message={t("rotateDialog.message")}
        confirmLabel={t("rotateDialog.confirm")}
        cancelLabel={t("cancel")}
        onConfirm={() => {
          if (pendingRotateId) handleRotateSecret(pendingRotateId);
        }}
        onCancel={() => setPendingRotateId(null)}
      />
    </Widget>
  );
}
