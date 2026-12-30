import "server-only";
import {
  recordAiUsage,
  type AiFeature,
  type AiUsageRecord,
} from "@/lib/ai-usage";
import { markTemporaryFallback } from "@/lib/groq-response";

export const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

/**
 * Preferred first, then fallbacks. Groq retires models and keys can be
 * restricted per project; a hard-coded model that the key cannot use made
 * every AI feature fail with `model_not_found`. Override with GROQ_MODEL.
 *
 * Groq also sets rate limits per model, so when one model returns 429 the
 * next one usually still has quota left. A 5xx is usually one model's outage,
 * so the same applies.
 */
const CANDIDATE_MODELS = [
  // Groq shut down llama-3.3-70b-versatile and llama-3.1-8b-instant on
  // 2026-08-16 (https://console.groq.com/docs/deprecations); calls to them
  // only return model_not_found. These are Groq's listed replacements.
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  // A preview model, so last: if Groq retires it, the model_not_found
  // handling below skips it like any other unavailable model.
  "qwen/qwen3.8-27b",
];

let workingModel: string | null = null;

const MODEL_UNAVAILABLE =
  /model_not_found|model_decommissioned|does not exist|model_permission_blocked/;

type ChatRequest = {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  max_tokens?: number;
  temperature?: number;
  reasoning_effort?: "low" | "medium" | "high";
};

/**
 * gpt-oss models reason before they answer, and Groq counts the reasoning
 * tokens against max_tokens. At the default effort they can use the whole
 * budget and return empty or cut-off content, so they default to low effort.
 */
function buildRequestBody(model: string, request: ChatRequest) {
  const body = { model, ...request };
  if (model.startsWith("openai/gpt-oss") && !body.reasoning_effort) {
    body.reasoning_effort = "low";
  }
  return body;
}

function candidates(): string[] {
  const preferred = [process.env.GROQ_MODEL, workingModel, ...CANDIDATE_MODELS];
  return [...new Set(preferred.filter((m): m is string => Boolean(m)))];
}

async function isModelUnavailable(res: Response): Promise<boolean> {
  // 400/404: the model was retired or the name is wrong.
  // 403: the org or project blocked this model in its Groq settings
  // (model_permission_blocked_org / model_permission_blocked_project).
  // Other 403s, like a network block, stay errors.
  if (res.status !== 404 && res.status !== 400 && res.status !== 403) {
    return false;
  }
  const body = await res.clone().text();
  return MODEL_UNAVAILABLE.test(body);
}

/** How one attempt ended: the parts of a usage record that depend on it. */
type AttemptResult = Omit<
  AiUsageRecord,
  "feature" | "provider" | "model" | "attempt" | "latencyMs"
> & { model?: string };

/**
 * An attempt that got no (complete) reply. Every caller's signal is an
 * AbortSignal.timeout, so an aborted one means the deadline passed. Anything
 * else is a transport failure, which fetch reports as a plain TypeError.
 */
function noReply(signal?: AbortSignal): AttemptResult {
  return {
    outcome: "error",
    errorKind: signal?.aborted ? "timeout" : "network",
  };
}

/**
 * Reads from an ok reply which model wrote it, what it cost and whether it is
 * complete. Reads a clone, so the caller still gets the reply unread. Never
 * throws: a body that can't be read here fails the caller's own read too, and
 * callers already handle that.
 */
async function describeReply(
  res: Response,
  signal?: AbortSignal
): Promise<AttemptResult> {
  let body: string;
  try {
    body = await res.clone().text();
  } catch {
    return noReply(signal);
  }

  let reply: {
    model?: string;
    choices?: Array<{
      finish_reason?: string | null;
      message?: { content?: unknown };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  try {
    reply = JSON.parse(body);
  } catch {
    return { outcome: "unusable" };
  }

  const choice = reply?.choices?.[0];
  const content = choice?.message?.content;
  const hasText = typeof content === "string" && content.trim() !== "";
  return {
    outcome:
      hasText && choice?.finish_reason !== "length" ? "success" : "unusable",
    model: reply?.model,
    inputTokens: reply?.usage?.prompt_tokens,
    // Includes the tokens gpt-oss models spend on reasoning.
    outputTokens: reply?.usage?.completion_tokens,
    stopReason: choice?.finish_reason ?? undefined,
  };
}

/**
 * POSTs a chat completion, moving to the next candidate model when Groq says
 * the model is unavailable, rate limited, failing with a 5xx, or rejecting with
 * a transient network error while the caller's signal is active. Returns the
 * final Response (ok or not) — or rethrows the final error when the last
 * candidate rejects at the network layer — so callers keep their own error
 * handling and fallbacks.
 *
 * An ok Response that a later model wrote after a temporary failure is
 * marked: check isTemporaryFallback() in groq-response.ts, and store such an
 * answer only briefly.
 * When every candidate fails, the result is the last temporary failure (429,
 * 5xx or network error), not a later "model unavailable". A key that can only
 * use some of the models gets model_not_found from the others on every call,
 * so that says nothing about why this request failed, and returning it would
 * hide a rate limit's status and Retry-After from the caller.
 *
 * Every attempt adds one usage record under `init.feature` (see ai-usage.ts),
 * so a fallback shows up as the failed model followed by the one that answered.
 */
export async function groqChatCompletion(
  request: ChatRequest,
  init: { feature: AiFeature; signal?: AbortSignal }
): Promise<Response> {
  let last: Response | null = null;
  let hasError = false;
  let lastError: unknown;
  let temporaryFailure = false;
  for (const [index, model] of candidates().entries()) {
    const startedAt = Date.now();
    const record = (result: AttemptResult) =>
      recordAiUsage({
        ...result,
        feature: init.feature,
        provider: "groq",
        model: result.model ?? model,
        attempt: index + 1,
        latencyMs: Date.now() - startedAt,
      });

    let res: Response;
    try {
      res = await fetch(GROQ_API_URL, {
        method: "POST",
        signal: init.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: JSON.stringify(buildRequestBody(model, request)),
      });
    } catch (err) {
      record(noReply(init.signal));
      if (init.signal?.aborted) throw err;
      // Transport errors (e.g. socket reset, DNS/TLS hiccup) are temporary:
      // try the next candidate, keep the preferred model first later, and only
      // surface the error if every candidate fails.
      last = null;
      hasError = true;
      lastError = err;
      temporaryFailure = true;
      continue;
    }
    record(
      res.ok
        ? await describeReply(res, init.signal)
        : { outcome: "error", errorKind: "http", errorStatus: res.status }
    );
    if (await isModelUnavailable(res)) {
      if (workingModel === model) workingModel = null;
      // Keep an earlier temporary failure: it is the real reason this request
      // failed, and the one callers can act on (e.g. a 429's Retry-After).
      if (!temporaryFailure) {
        last = res;
        hasError = false;
      }
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      // Rate limits and server errors are temporary: try the next model for
      // this request, but keep the preferred model first for later requests.
      // Each model is tried once, and the caller's signal bounds the total.
      last = res;
      hasError = false;
      temporaryFailure = true;
      continue;
    }
    if (!res.ok) return res;
    // A stand-in for a model that is only briefly unavailable: don't make it
    // the working model, and let callers cache its answer only briefly.
    if (temporaryFailure) return markTemporaryFallback(res);
    workingModel = model;
    return res;
  }
  if (hasError) throw lastError;
  return last ?? new Response(null, { status: 503 });
}
