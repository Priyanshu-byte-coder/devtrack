/**
 * Usage records for AI calls: which model answered, how long it took, how
 * many tokens it used and how the attempt ended.
 *
 * Without these, nothing shows what an AI feature costs, how often a
 * provider fails, or whether a prompt or caching change helped. Only
 * console.warn/console.error reach Sentry (see sentry.server.config.ts), so
 * these go through Sentry.logger.info as structured logs instead.
 *
 * Privacy: a record holds numbers, enums and model ids only. Never pass
 * prompts, model output, metrics, repository names, user ids or keys here.
 *
 * Best effort: recordAiUsage never throws, so a logging problem can't break
 * the AI call it describes.
 *
 * @module ai-usage
 */

import "server-only";
import * as Sentry from "@sentry/nextjs";

export type AiFeature =
  | "weekly_summary"
  | "ai_mentor"
  | "personality"
  | "project_tutor"
  | "ai_resume";
export type AiProvider = "anthropic" | "groq";

/**
 * - `success`: a complete reply came back. Groq's is recorded before the
 *   feature reads it, so the feature can still reject it (e.g. invalid JSON).
 * - `unusable`: the provider answered, but the reply was cut off, refused,
 *   empty or unreadable.
 * - `error`: the request failed (HTTP error, timeout or network failure).
 */
export type AiUsageOutcome = "success" | "unusable" | "error";

export type AiErrorKind = "http" | "timeout" | "network" | "unknown";

export interface AiUsageRecord {
  feature: AiFeature;
  provider: AiProvider;
  /** The model that answered, or the one requested when the call failed. */
  model: string;
  /** 1 for the first try, 2 for the first retry or fallback model, and so on. */
  attempt: number;
  latencyMs: number;
  outcome: AiUsageOutcome;
  inputTokens?: number;
  outputTokens?: number;
  /** The provider's own stop reason, e.g. "max_tokens" or Groq's "length". */
  stopReason?: string;
  errorStatus?: number;
  errorKind?: AiErrorKind;
}

/** Log message every usage record is sent with, so they can be filtered. */
export const AI_USAGE_MESSAGE = "ai.usage";

type Attributes = Record<string, string | number>;

/** The one place records leave the app. Switching destinations changes only this. */
function emit(attributes: Attributes): void {
  Sentry.logger.info(AI_USAGE_MESSAGE, attributes);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isLabel(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Records one AI attempt. Never throws. */
export function recordAiUsage(record: AiUsageRecord): void {
  try {
    const attributes: Attributes = {
      feature: record.feature,
      provider: record.provider,
      model: isLabel(record.model) ? record.model : "unknown",
      attempt: record.attempt,
      latency_ms: isCount(record.latencyMs) ? Math.round(record.latencyMs) : 0,
      outcome: record.outcome,
    };
    if (isCount(record.inputTokens)) {
      attributes.input_tokens = record.inputTokens;
    }
    if (isCount(record.outputTokens)) {
      attributes.output_tokens = record.outputTokens;
    }
    if (isLabel(record.stopReason)) attributes.stop_reason = record.stopReason;
    if (isCount(record.errorStatus)) {
      attributes.error_status = record.errorStatus;
    }
    if (record.errorKind) attributes.error_kind = record.errorKind;

    emit(attributes);
  } catch {
    // Usage records are best effort: never let them break an AI call.
  }
}

/**
 * Sorts a failed request into an error kind without reading its message,
 * which can contain provider text.
 *
 * Provider SDKs give connection errors a generic name ("Error") and an
 * undefined `status`, and class names can change when the code is bundled,
 * so this goes by shape: a numeric `status` is an HTTP error, a `status`
 * property without a number is a connection failure.
 */
export function classifyAiError(err: unknown): {
  errorKind: AiErrorKind;
  errorStatus?: number;
} {
  if (!(err instanceof Error)) return { errorKind: "unknown" };
  const status = (err as { status?: unknown }).status;
  if (typeof status === "number") {
    return { errorKind: "http", errorStatus: status };
  }
  if (err.name === "AbortError" || err.name === "TimeoutError") {
    return { errorKind: "timeout" };
  }
  if ("status" in err) return { errorKind: "network" };
  return { errorKind: "unknown" };
}
