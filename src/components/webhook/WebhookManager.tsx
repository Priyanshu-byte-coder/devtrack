"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import ConfirmModal from "@/components/ConfirmModal";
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

/**
 * All available webhook events.
 */
const AVAILABLE_EVENTS = [
  {
    value: "streak.milestone_reached",
    label: "Streak Milestone Reached",
    group: "Activity Alerts",
    description:
      "Fired when a user hits a streak milestone (7, 30, 100 days, etc.)",
  },
  {
    value: "goal.completed",
    label: "Goal Completed",
    group: "Activity Alerts",
    description: "Fired when a weekly coding goal is marked complete",
  },
  {
    value: "weekly_summary.ready",
    label: "Weekly Summary Ready",
    group: "Activity Alerts",
    description: "Fired when the weekly coding summary is generated",
  },
  {
    value: "goal.created",
    label: "Goal Created",
    group: "Goals",
    description: "Fired when a new goal is created",
  },
  {
    value: "streak.milestone",
    label: "Streak Milestone (legacy)",
    group: "Streaks",
    description: "Legacy streak milestone event",
  },
  {
    value: "daily.summary",
    label: "Daily Summary",
    group: "Summaries",
    description: "Daily activity summary dispatch",
  },
  {
    value: "weekly.summary",
    label: "Weekly Summary (legacy)",
    group: "Summaries",
    description: "Legacy weekly summary event",
  },
  {
    value: "metrics.updated",
    label: "Metrics Updated",
    group: "Metrics",
    description: "Fired when metrics are refreshed",
  },
];

const CONTENT_TYPES = [
  { value: "application/json", label: "application/json (default)" },
  {
    value: "application/x-www-form-urlencoded",
    label: "application/x-www-form-urlencoded",
  },
];

export default function WebhookManager() {
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [loading, setLoading] = useState(true);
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

  const [selectedWebhook, setSelectedWebhook] = useState<string | null>(null);
  const [webhookDetails, setWebhookDetails] = useState<{
    config: WebhookConfig;
    deliveries: WebhookDelivery[];
  } | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ action: "delete" | "rotate"; id: string } | null>(null);
  const [confirmationLoading, setConfirmationLoading] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  const loadWebhooks = useCallback(async () => {
    try {
      const res = await fetch("/api/webhooks/custom");
      if (res.ok) {
        const data = await res.json();
        setWebhooks(data.webhooks || []);
      }
    } catch {
      setWebhooks([]);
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
        throw new Error(data.error || "Failed to create webhook");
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
      setCreatingError(
        err instanceof Error ? err.message : "Failed to create webhook"
      );
    } finally {
      setCreating(false);
    }
  }

  function handleDelete(id: string) {
    setConfirmation({ action: "delete", id });
  }

  async function handleToggleEnabled(id: string, currentEnabled: boolean) {
    try {
      const res = await fetch(`/api/webhooks/custom/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_enabled: !currentEnabled }),
      });

      if (res.ok) {
        await loadWebhooks();
        if (selectedWebhook === id && webhookDetails) {
          const updated = await res.json();
          setWebhookDetails({
            ...webhookDetails,
            config: updated.webhook,
          });
        }
      }
    } catch {
      console.error("Failed to toggle webhook");
    }
  }

  async function viewDetails(id: string) {
    setSelectedWebhook(id);
    setDetailsLoading(true);
    setTestResult(null);

    try {
      const res = await fetch(`/api/webhooks/custom/${id}`);
      if (res.ok) {
        const data = await res.json();
        setWebhookDetails(data);
      }
    } catch {
      setWebhookDetails(null);
    } finally {
      setDetailsLoading(false);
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
          ? "Test delivery successful"
          : data.error || `Failed (HTTP ${data.statusCode})`,
      });

      if (selectedWebhook === id && webhookDetails) {
        viewDetails(id);
      }
    } catch {
      setTestResult({
        success: false,
        message: "Failed to send test",
      });
    } finally {
      setTestingId(null);
    }
  }

  function handleRotateSecret(id: string) {
    setConfirmation({ action: "rotate", id });
  }

  async function confirmAction() {
    if (!confirmation) return;

    const { action, id } = confirmation;
    setConfirmationLoading(true);
    try {
      if (action === "delete") {
        const response = await fetch(`/api/webhooks/custom/${id}`, {
          method: "DELETE",
        });
        if (!response.ok) throw new Error("Failed to delete webhook");
        await loadWebhooks();
        if (selectedWebhook === id) {
          setSelectedWebhook(null);
          setWebhookDetails(null);
        }
      } else {
        const response = await fetch(`/api/webhooks/custom/${id}/rotate-secret`, {
          method: "POST",
        });
        if (!response.ok) throw new Error("Failed to rotate secret");
        const data = await response.json();
        setNewSecret(data.secretKey);
        if (selectedWebhook === id) await viewDetails(id);
      }
    } catch (error) {
      console.error(
        action === "delete" ? "Failed to delete webhook" : "Failed to rotate secret",
        error
      );
    } finally {
      setConfirmationLoading(false);
      setConfirmation(null);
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
      toast.error("Failed to copy the secret. Select it and copy it manually.");
    }
  }

  function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function getEventLabel(eventValue: string): string {
    return (
      AVAILABLE_EVENTS.find((e) => e.value === eventValue)?.label || eventValue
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

  const activityAlertEvents = AVAILABLE_EVENTS.filter(
    (e) => e.group === "Activity Alerts"
  );
  const otherEvents = AVAILABLE_EVENTS.filter(
    (e) => e.group !== "Activity Alerts"
  );

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            Outbound Webhooks
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Receive HTTP POST requests when DevTrack activity events occur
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
          {showCreateForm ? "Cancel" : "Add Webhook"}
        </button>
      </div>

      {newSecret && (
        <div className="mb-6 rounded-lg border border-success/30 bg-success/10 p-4">
          <p className="text-sm font-semibold text-[var(--success)]">
            Webhook Created!
          </p>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Save this secret token — it will not be shown again. Use it to
            verify the{" "}
            <code className="font-mono text-xs">X-Webhook-Signature</code>{" "}
            header (HMAC-SHA256) on your endpoint.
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
              <CopyFeedback copied={isCopied()} label="Copy" />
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
              Name
            </label>
            <input
              id="webhook-name"
              name="name"
              type="text"
              autoComplete="off"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="My Dashboard Integration"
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
              Payload URL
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
              Content-Type
            </label>
            <select
              id="webhook-content-type"
              name="contentType"
              value={formContentType}
              onChange={(e) => setFormContentType(e.target.value)}
              disabled={creating}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)]"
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
              Secret Token{" "}
              <span className="normal-case font-normal text-[var(--muted-foreground)]">
                (optional — leave blank to auto-generate)
              </span>
            </label>
            <input
              id="webhook-secret-token"
              name="secretToken"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={formSecretToken}
              onChange={(e) => setFormSecretToken(e.target.value)}
              placeholder="my-shared-secret"
              disabled={creating}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)] font-mono"
            />
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              DevTrack signs payloads with HMAC-SHA256. The signature is sent in
              the <code className="font-mono">X-Webhook-Signature</code> header
              as <code className="font-mono">sha256=&lt;hex&gt;</code>.
            </p>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Which events trigger this webhook?
            </label>

            <div className="mb-3">
              <p className="mb-2 text-xs font-semibold text-[var(--accent)] uppercase tracking-wide flex items-center gap-1">
                <span>🔔</span>
                <span>Activity Alerts</span>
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
                Other Events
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
            {creating ? "Creating…" : "Create Webhook"}
          </button>
        </form>
      )}

      {webhooks.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--control)] p-6 text-center">
          <p className="text-sm text-[var(--muted-foreground)]">
            No webhooks configured yet
          </p>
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
                        Disabled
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
                      webhook.is_enabled ? "Disable webhook" : "Enable webhook"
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
                    title="View details"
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
                    title="Send test payload"
                  >
                    {testingId === webhook.id ? "Testing…" : "Test"}
                  </button>
                  <button
                    onClick={() => handleDelete(webhook.id)}
                    className="p-2 rounded-lg border border-destructive/30 text-[var(--destructive)] hover:bg-destructive/10 transition-colors"
                    title="Delete webhook"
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

      {selectedWebhook && webhookDetails && !detailsLoading && (
        <div className="mt-6 rounded-lg border border-[var(--border)] p-4">
          <h3 className="font-semibold text-[var(--card-foreground)] mb-4">
            Webhook Details: {webhookDetails.config.name}
          </h3>

          <div className="flex gap-2 mb-4">
            <button
              onClick={() => handleTest(selectedWebhook)}
              disabled={testingId === selectedWebhook}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-sm font-medium text-white hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              {testingId === selectedWebhook ? "Sending…" : "Send Test"}
            </button>
            <button
              onClick={() => handleRotateSecret(selectedWebhook)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-sm font-medium text-[var(--foreground)] hover:bg-[var(--control)] transition-colors"
            >
              Rotate Secret
            </button>
          </div>

          {webhookDetails.deliveries.length > 0 ? (
            <div>
              <h4 className="text-sm font-medium text-[var(--muted-foreground)] mb-2">
                Recent Deliveries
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
                      {delivery.status_code || "Error"}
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
              No deliveries yet
            </p>
          )}
        </div>
      )}
      <ConfirmModal
        isOpen={confirmation !== null}
        title={confirmation?.action === "delete" ? "Delete webhook?" : "Rotate webhook secret?"}
        message={
          confirmation?.action === "delete"
            ? "This permanently deletes the webhook and its delivery history. This action cannot be undone."
            : "A new secret will be generated. Update your endpoint to use the new key before verifying webhook signatures."
        }
        confirmLabel={
          confirmationLoading
            ? confirmation?.action === "delete" ? "Deleting…" : "Rotating…"
            : confirmation?.action === "delete" ? "Delete webhook" : "Rotate secret"
        }
        cancelLabel="Cancel"
        destructive
        disabled={confirmationLoading}
        onConfirm={confirmAction}
        onCancel={() => setConfirmation(null)}
      />
    </div>
  );
}
