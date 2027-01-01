import { toDatabaseJson } from "@/lib/database-json";
import { safeWebhookFetch } from "@/lib/safe-webhook-fetch";
import { encodeWebhookBody } from "@/lib/webhook-body";
import { createHmac, randomBytes, randomUUID } from "crypto";
import { supabaseAdmin } from "./supabase";
import { encryptToken, decryptToken } from "./crypto";

export interface WebhookPayload {
  event: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface WebhookDeliveryResult {
  success: boolean;
  statusCode?: number;
  error?: string;
}

const WEBHOOK_EVENTS = [
  "streak.milestone_reached",
  "goal.completed",
  "weekly_summary.ready",
  "goal.created",
  "streak.milestone",
  "daily.summary",
  "weekly.summary",
  "metrics.updated",
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const ACTIVITY_ALERT_EVENTS = [
  "streak.milestone_reached",
  "goal.completed",
  "weekly_summary.ready",
] as const satisfies readonly WebhookEvent[];

export type ActivityAlertEvent = (typeof ACTIVITY_ALERT_EVENTS)[number];

export function isValidWebhookEvent(event: string): event is WebhookEvent {
  return (WEBHOOK_EVENTS as readonly string[]).includes(event);
}

export function isActivityAlertEvent(
  event: string
): event is ActivityAlertEvent {
  return (ACTIVITY_ALERT_EVENTS as readonly string[]).includes(event);
}

export function getAvailableEvents(): readonly string[] {
  return WEBHOOK_EVENTS;
}

export function getActivityAlertEvents(): readonly string[] {
  return ACTIVITY_ALERT_EVENTS;
}

export function generateSecretKey(): string {
  return randomBytes(32).toString("hex");
}

export function encryptSecretKey(secret: string): {
  encrypted: string;
  iv: string;
} {
  return encryptToken(secret);
}

export function decryptSecretKey(
  encrypted: string,
  iv: string | null
): string | null {
  return iv ? decryptToken(encrypted, iv) : null;
}

export function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DELIVERIES_PER_WEBHOOK = 100;

/** Keeps the delivery log bounded. Best effort: a failure never fails a send. */
async function pruneDeliveries(webhookId: string): Promise<void> {
  try {
    const { data: oldestKept } = await supabaseAdmin
      .from("webhook_deliveries")
      .select("delivered_at")
      .eq("webhook_id", webhookId)
      .order("delivered_at", { ascending: false })
      .range(MAX_DELIVERIES_PER_WEBHOOK - 1, MAX_DELIVERIES_PER_WEBHOOK - 1)
      .maybeSingle();

    const ageCutoff = new Date(Date.now() - DELIVERY_RETENTION_MS).getTime();
    const countCutoff = oldestKept?.delivered_at
      ? new Date(oldestKept.delivered_at).getTime()
      : 0;

    const { error } = await supabaseAdmin
      .from("webhook_deliveries")
      .delete()
      .eq("webhook_id", webhookId)
      .lt(
        "delivered_at",
        new Date(Math.max(ageCutoff, countCutoff)).toISOString()
      );
    if (error) throw error;
  } catch (error) {
    console.error("[webhook-dispatcher] Failed to prune deliveries:", error);
  }
}

export async function dispatchWebhook(
  webhookId: string,
  event: string,
  data: Record<string, unknown>
): Promise<WebhookDeliveryResult> {
  const { data: webhook, error } = await supabaseAdmin
    .from("webhook_configs")
    .select("*")
    .eq("id", webhookId)
    .eq("is_enabled", true)
    .single();

  if (error || !webhook) {
    return { success: false, error: "Webhook not found or disabled" };
  }

  const secret = decryptSecretKey(webhook.secret_key, webhook.secret_iv);
  if (!secret) {
    return { success: false, error: "Failed to decrypt webhook secret" };
  }

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  const contentType: string =
    (webhook as { content_type?: string }).content_type ?? "application/json";
  const body = encodeWebhookBody(JSON.stringify(payload), contentType);
  const signature = signPayload(body, secret);
  // One id per delivery, also the id of its log row.
  const deliveryId = randomUUID();

  const { isSafeUrl } = await import("./ssrf-protection");
  const safe = await isSafeUrl(webhook.url);
  if (!safe) {
    const errorMessage =
      "SSRF protection: blocked request to private/internal address";
    await supabaseAdmin.from("webhook_deliveries").insert({
      id: deliveryId,
      webhook_id: webhookId,
      event,
      payload: toDatabaseJson(payload),
      success: false,
      error_message: errorMessage,
    });
    await pruneDeliveries(webhookId);
    return { success: false, error: errorMessage };
  }

  let statusCode: number | undefined;
  let errorMessage: string | undefined;

  try {
    const response = await safeWebhookFetch(webhook.url, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
        "X-Webhook-Signature": `sha256=${signature}`,
        "X-Webhook-Event": event,
        "X-Webhook-Delivery-Id": deliveryId,
        "X-Webhook-Id": webhookId,
        "X-DevTrack-Version": "1",
      },
      body,
      signal: AbortSignal.timeout(10000),
      redirect: "manual",
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");

      if (!location) {
        throw new Error("Redirect response missing location header");
      }

      const redirectSafe = await isSafeUrl(location);

      if (!redirectSafe) {
        throw new Error(
          "SSRF protection: blocked redirect to private/internal address"
        );
      }
    }

    statusCode = response.status;
    const success = response.ok;

    await supabaseAdmin.from("webhook_deliveries").insert({
      id: deliveryId,
      webhook_id: webhookId,
      event,
      payload: toDatabaseJson(payload),
      status_code: statusCode,
      success,
      error_message: success ? null : `HTTP ${statusCode}`,
    });
    await pruneDeliveries(webhookId);

    return { success, statusCode };
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unknown error";

    await supabaseAdmin.from("webhook_deliveries").insert({
      id: deliveryId,
      webhook_id: webhookId,
      event,
      payload: toDatabaseJson(payload),
      success: false,
      error_message: errorMessage,
    });
    await pruneDeliveries(webhookId);

    return { success: false, error: errorMessage };
  }
}

export async function dispatchToAllWebhooks(
  userId: string,
  event: string,
  data: Record<string, unknown>
): Promise<void> {
  const MAX_WEBHOOKS_PER_USER = 5;

  const { data: webhooks } = await supabaseAdmin
    .from("webhook_configs")
    .select("id")
    .eq("user_id", userId)
    .eq("is_enabled", true)
    .contains("events", [event])
    .limit(MAX_WEBHOOKS_PER_USER);

  if (!webhooks) return;

  await Promise.all(
    webhooks.map((webhook) => dispatchWebhook(webhook.id, event, data))
  );
}

export async function dispatchActivityAlert(
  userId: string,
  event: ActivityAlertEvent,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await dispatchToAllWebhooks(userId, event, {
      ...data,
      devtrack_event: event,
    });
  } catch (err) {
    console.error(`[webhook-dispatcher] Failed to dispatch ${event}:`, err);
  }
}
