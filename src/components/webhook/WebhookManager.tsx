"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import ConfirmModal from "@/components/ConfirmModal";
import { useLocale, useTranslations } from "next-intl";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { nativeSelectClass } from "@/components/ui/select";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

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

const CONTENT_TYPES = [
  { value: "application/json", label: "application/json (default)" },
  {
    value: "application/x-www-form-urlencoded",
    label: "application/x-www-form-urlencoded",
  },
];

export default function WebhookManager() {
  const t = useTranslations("settings.webhooks");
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
        throw new Error(data.error || t("createFailed"));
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
      setCreatingError(err instanceof Error ? err.message : t("createFailed"));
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
          : data.error || `Failed (HTTP ${data.statusCode})`,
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
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(dateStr));
  }

  function getEventLabel(eventValue: string): string {
    return (
      availableEvents.find((e) => e.value === eventValue)?.label || eventValue
    );
  }

  if (loading) {
    return (
      <div className="px-frame bg-[var(--card)] p-6">
        <div className="h-6 w-40 bg-[var(--card-muted)] rounded animate-pulse mb-4" />
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-20 bg-[var(--card-muted)] rounded animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const activityAlertEvents = availableEvents.filter(
    (e) => e.group === "Activity Alerts"
  );
  const otherEvents = availableEvents.filter(
    (e) => e.group !== "Activity Alerts"
  );

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("title")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("description")}
          </p>
        </div>

        <button
          onClick={() => {
            setShowCreateForm(!showCreateForm);
            setNewSecret(null);
            setCreatingError(null);
          }}
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
        >
          {showCreateForm ? t("cancel") : t("addWebhook")}
        </button>
      </div>

      {newSecret && (
        <div className="mb-6 rounded-lg border border-success/30 bg-success/10 p-4">
          <p className="text-sm font-semibold text-[var(--success)]">
            {t("createdTitle")}
          </p>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {t.rich("createdHint", {
              code: (chunks) => (
                <code className="font-mono text-xs">{chunks}</code>
              ),
            })}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 block rounded bg-[var(--control)] p-2 font-mono text-xs break-all">
              {newSecret}
            </code>
            <button
              type="button"
              onClick={() => copySecret(newSecret)}
              className="flex-shrink-0 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-accent/10 transition-colors"
            >
              <CopyFeedback copied={isCopied()} label={t("copy")} />
            </button>
          </div>
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="mb-6 border border-[var(--border)] bg-[var(--control)] p-4 space-y-4"
        >
          <div>
            <label
              htmlFor="webhook-name"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              {t("nameLabel")}
            </label>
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
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="webhook-url"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              {t("urlLabel")}
            </label>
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
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="webhook-content-type"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              {t("contentTypeLabel")}
            </label>
            <select
              id="webhook-content-type"
              name="contentType"
              value={formContentType}
              onChange={(e) => setFormContentType(e.target.value)}
              disabled={creating}
              className={`${nativeSelectClass} w-full px-3 py-2 text-sm`}
            >
              {CONTENT_TYPES.map((ct) => (
                <option key={ct.value} value={ct.value}>
                  {ct.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="webhook-secret-token"
              className="mb-1 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              {t.rich("secretTokenLabel", {
                optional: (chunks) => (
                  <span className="normal-case font-normal text-[var(--muted-foreground)]">
                    {chunks}
                  </span>
                ),
              })}
            </label>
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
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)] font-mono"
            />
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {t.rich("secretTokenHint", {
                code: (chunks) => <code className="font-mono">{chunks}</code>,
              })}
            </p>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              {t("eventsLabel")}
            </label>

            <div className="mb-3">
              <p className="mb-2 text-xs font-semibold text-[var(--accent)] uppercase tracking-wide flex items-center gap-1">
                <span>🔔</span>
                <span>{t("activityAlerts")}</span>
              </p>
              <div className="space-y-1">
                {activityAlertEvents.map((event) => (
                  <label
                    key={event.value}
                    className={`flex items-start gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors text-sm ${
                      formEvents.includes(event.value)
                        ? "border-[var(--accent)] bg-accent/10 text-[var(--foreground)]"
                        : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-accent/50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      name="events"
                      value={event.value}
                      aria-label={event.label}
                      checked={formEvents.includes(event.value)}
                      onChange={() => toggleEvent(event.value)}
                      disabled={creating}
                      className="sr-only"
                    />
                    <span
                      className={`mt-0.5 h-4 w-4 flex-shrink-0 rounded border flex items-center justify-center ${
                        formEvents.includes(event.value)
                          ? "bg-[var(--accent)] border-[var(--accent)]"
                          : "border-[var(--border)]"
                      }`}
                    >
                      {formEvents.includes(event.value) && (
                        <svg
                          className="h-3 w-3 text-white"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={3}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      )}
                    </span>
                    <span className="flex-1">
                      <span className="block font-medium">{event.label}</span>
                      <span className="block text-xs text-[var(--muted-foreground)]">
                        {event.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wide">
                {t("otherEvents")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {otherEvents.map((event) => (
                  <label
                    key={event.value}
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors text-sm ${
                      formEvents.includes(event.value)
                        ? "border-[var(--accent)] bg-accent/10 text-[var(--foreground)]"
                        : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-accent/50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      name="events"
                      value={event.value}
                      aria-label={event.label}
                      checked={formEvents.includes(event.value)}
                      onChange={() => toggleEvent(event.value)}
                      disabled={creating}
                      className="sr-only"
                    />
                    <span
                      className={`h-4 w-4 rounded border flex items-center justify-center ${
                        formEvents.includes(event.value)
                          ? "bg-[var(--accent)] border-[var(--accent)]"
                          : "border-[var(--border)]"
                      }`}
                    >
                      {formEvents.includes(event.value) && (
                        <svg
                          className="h-3 w-3 text-white"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={3}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      )}
                    </span>
                    <span>{event.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {creatingError && (
            <p className="text-sm text-[var(--destructive)]">{creatingError}</p>
          )}

          <button
            type="submit"
            disabled={creating || formEvents.length === 0}
            className="w-full rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {creating ? t("creating") : t("createWebhook")}
          </button>
        </form>
      )}

      {loadFailed ? (
        <div className="border border-[var(--border)] bg-[var(--control)] p-6 text-center">
          <p role="alert" className="mb-4 text-sm text-[var(--destructive)]">
            {t("loadFailed")}
          </p>
          <button
            type="button"
            onClick={() => void loadWebhooks()}
            className="px-btn px-btn-sm px-btn-ghost"
          >
            {t("tryAgain")}
          </button>
        </div>
      ) : webhooks.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--control)] p-6 text-center">
          <p className="text-sm text-[var(--muted-foreground)]">{t("empty")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {webhooks.map((webhook) => (
            <div
              key={webhook.id}
              className="border border-[var(--border)] bg-[var(--control)] p-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-[var(--foreground)] truncate">
                      {webhook.name}
                    </h3>
                    {!webhook.is_enabled && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-muted-foreground/20 text-[var(--muted-foreground)]">
                        {t("disabled")}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)] truncate">
                    {webhook.url}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {webhook.events.map((event) => (
                      <span
                        key={event}
                        className="text-xs px-2 py-0.5 rounded-full bg-accent/10 text-[var(--accent)]"
                      >
                        {getEventLabel(event)}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() =>
                      handleToggleEnabled(webhook.id, webhook.is_enabled)
                    }
                    className="p-2 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    title={
                      webhook.is_enabled
                        ? t("disableWebhook")
                        : t("enableWebhook")
                    }
                    aria-label={
                      webhook.is_enabled
                        ? t("disableWebhook")
                        : t("enableWebhook")
                    }
                  >
                    {webhook.is_enabled ? (
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    ) : (
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
                        />
                      </svg>
                    )}
                  </button>
                  <button
                    onClick={() => viewDetails(webhook.id)}
                    className="p-2 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    title={t("viewDetails")}
                    aria-label={t("viewDetails")}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                      />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                      />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleTest(webhook.id)}
                    disabled={testingId === webhook.id}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--foreground)] hover:bg-accent/10 transition-colors disabled:opacity-60"
                    title={t("sendTestPayload")}
                  >
                    {testingId === webhook.id ? t("testing") : t("test")}
                  </button>
                  <button
                    onClick={() => setPendingDeleteId(webhook.id)}
                    className="p-2 rounded-lg border border-destructive/30 text-[var(--destructive)] hover:bg-destructive/10 transition-colors"
                    title={t("deleteWebhook")}
                    aria-label={t("deleteWebhook")}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {testResult && (
        <div
          className={`mt-4 rounded-lg border p-4 ${
            testResult.success
              ? "border-success/30 bg-success/10 text-[var(--success)]"
              : "border-destructive/30 bg-destructive/10 text-[var(--destructive)]"
          }`}
        >
          {testResult.message}
        </div>
      )}

      {detailsLoading && (
        <div className="mt-4 p-4 rounded-lg border border-[var(--border)]">
          <div className="h-20 bg-[var(--card-muted)] rounded animate-pulse" />
        </div>
      )}

      {webhookDetails && !detailsLoading && (
        <div className="mt-6 rounded-lg border border-[var(--border)] p-4">
          <h3 className="font-semibold text-[var(--card-foreground)] mb-4">
            {t("detailsTitle", { name: webhookDetails.config.name })}
          </h3>

          <div className="flex gap-2 mb-4">
            <button
              onClick={() => handleTest(webhookDetails.config.id)}
              disabled={testingId === webhookDetails.config.id}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-sm font-medium text-white hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              {testingId === webhookDetails.config.id
                ? t("sending")
                : t("sendTest")}
            </button>
            <button
              onClick={() => setPendingRotateId(webhookDetails.config.id)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-sm font-medium text-[var(--foreground)] hover:bg-[var(--control)] transition-colors"
            >
              {t("rotateSecret")}
            </button>
          </div>

          {webhookDetails.deliveries.length > 0 ? (
            <div>
              <h4 className="text-sm font-medium text-[var(--muted-foreground)] mb-2">
                {t("recentDeliveries")}
              </h4>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {webhookDetails.deliveries.map((delivery) => (
                  <div
                    key={delivery.id}
                    className="flex items-center gap-3 p-2 rounded-lg bg-[var(--control)] text-sm"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        delivery.success
                          ? "bg-[var(--success)]"
                          : "bg-[var(--destructive)]"
                      }`}
                    />
                    <span className="flex-1 text-[var(--foreground)]">
                      {getEventLabel(delivery.event)}
                    </span>
                    <span className="text-[var(--muted-foreground)] text-xs">
                      {delivery.status_code || t("deliveryError")}
                    </span>
                    <span className="text-[var(--muted-foreground)] text-xs">
                      {formatDate(delivery.delivered_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--muted-foreground)]">
              {t("noDeliveries")}
            </p>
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
    </div>
  );
}
