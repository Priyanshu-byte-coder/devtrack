import "server-only";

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
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-120b",
  "llama-3.1-8b-instant",
];

// Give each non-final candidate a bounded attempt budget so one hung socket
// cannot burn the entire caller timeout before fallbacks are tried.
const DEFAULT_ATTEMPT_TIMEOUT_MS = 9_000;
const MODEL_MEMORY_TTL_MS = 5 * 60 * 1000;

let workingModel: { model: string; expiresAt: number } | null = null;

const MODEL_UNAVAILABLE =
  /model_not_found|model_decommissioned|does not exist|model_permission_blocked/;

type ChatRequest = {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  max_tokens?: number;
  temperature?: number;
  reasoning_effort?: "low" | "medium" | "high";
};

type CompletionChoice = {
  finish_reason?: string | null;
  message?: { content?: string | null };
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
  const cached =
    workingModel && workingModel.expiresAt > Date.now()
      ? workingModel.model
      : null;
  if (workingModel && !cached) workingModel = null;
  const preferred = [process.env.GROQ_MODEL, cached, ...CANDIDATE_MODELS];
  return [...new Set(preferred.filter((m): m is string => Boolean(m)))];
}

async function isEmptyLengthReply(res: Response): Promise<boolean> {
  try {
    const data = (await res.clone().json()) as {
      choices?: CompletionChoice[];
    } | null;
    const choice = data?.choices?.[0];
    return (
      choice?.finish_reason === "length" &&
      !(choice.message?.content ?? "").trim()
    );
  } catch {
    return false;
  }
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

/**
 * POSTs a chat completion, moving to the next candidate model when Groq says
 * the model is unavailable, rate limited or failing with a 5xx. Returns the
 * final Response (ok or not) so callers keep their own error handling and
 * fallbacks.
 */
export async function groqChatCompletion(
  request: ChatRequest,
  init: { signal?: AbortSignal; attemptTimeoutMs?: number } = {}
): Promise<Response> {
  let last: Response | null = null;
  let temporaryFailure = false;
  const modelList = candidates();

  for (let i = 0; i < modelList.length; i++) {
    const model = modelList[i];
    const hasMore = i < modelList.length - 1;
    const rawTimeoutMs =
      init.attemptTimeoutMs ??
      (hasMore || !init.signal ? DEFAULT_ATTEMPT_TIMEOUT_MS : undefined);
    const attemptTimeoutMs =
      rawTimeoutMs !== undefined &&
      Number.isFinite(rawTimeoutMs) &&
      rawTimeoutMs > 0
        ? rawTimeoutMs
        : undefined;

    const attemptController = attemptTimeoutMs ? new AbortController() : null;
    const timer =
      attemptController && attemptTimeoutMs
        ? setTimeout(
            () =>
              attemptController.abort(
                new DOMException("Groq attempt timed out", "TimeoutError")
              ),
            attemptTimeoutMs
          )
        : null;

    const signal =
      attemptController && init.signal
        ? AbortSignal.any([init.signal, attemptController.signal])
        : (init.signal ?? attemptController?.signal);

    let res: Response;
    try {
      res = await fetch(GROQ_API_URL, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: JSON.stringify(buildRequestBody(model, request)),
      });
    } catch (err) {
      if (init.signal?.aborted) throw err;
      last = last ?? new Response(null, { status: 503 });
      temporaryFailure = true;
      continue;
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (await isModelUnavailable(res)) {
      last = res;
      if (workingModel?.model === model) workingModel = null;
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      // Rate limits and server errors are temporary: try the next model for
      // this request, but keep the preferred model first for later requests.
      // Each model is tried once, and the caller's signal bounds the total.
      last = res;
      temporaryFailure = true;
      continue;
    }
    if (res.ok && hasMore && (await isEmptyLengthReply(res))) {
      last = res;
      temporaryFailure = true;
      continue;
    }
    if (res.ok && !temporaryFailure) {
      workingModel = { model, expiresAt: Date.now() + MODEL_MEMORY_TTL_MS };
    }
    return res;
  }
  return last ?? new Response(null, { status: 503 });
}
