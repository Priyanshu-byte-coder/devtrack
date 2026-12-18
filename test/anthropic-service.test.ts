/**
 * Tests for src/lib/anthropic.ts (Anthropic service layer)
 *
 * Coverage
 * --------
 * Missing API key    — returns null immediately, logs warning, no SDK call
 * Successful call    — trims whitespace, returns the summary string
 * Prompt safety      — metrics encoded as JSON (not interpolated), injection
 *                      resistance, long topRepo values forwarded verbatim
 * Malformed response — non-text block → null, empty text → null
 * Retry logic        — 529 retries and succeeds on second attempt,
 *                      non-retryable 401 bails immediately,
 *                      all retries exhausted → null
 * Usage records      — one per attempt (success, unusable, error, timeout),
 *                      with model, tokens and latency but no prompt or output
 *
 * Module isolation
 * ----------------
 * The service module uses a cached Anthropic client singleton (_client).
 * vi.resetModules() before each test clears that cache so different
 * ANTHROPIC_API_KEY stubs take effect correctly.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Shared fixture ────────────────────────────────────────────────────────────

const VALID_METRICS = {
  commits: { current: 12, previous: 8, delta: 4, trend: "up" as const },
  prs: {
    thisWeek: { opened: 3, merged: 2 },
    lastWeek: { opened: 2, merged: 1 },
  },
  streak: 7,
  topRepo: "owner/devtrack",
  activeDays: { thisWeek: 5, lastWeek: 4 },
};

// ── SDK mock ──────────────────────────────────────────────────────────────────
//
// We mock @anthropic-ai/sdk at the file level so Vitest hoists it above all
// imports.  The real generate functions import this dynamically (after
// vi.resetModules() in beforeEach) so each test gets a fresh module instance
// with the stubbed SDK wired up.

const messagesCreate = vi.fn();

vi.mock("@anthropic-ai/sdk", () => {
  // The production code uses `Anthropic.APIError` as a static property on
  // the default export.  Since isRetryable() now duck-types on .status rather
  // than using instanceof, this property doesn't actually need to be a real
  // class — but it must exist to avoid "Right-hand side of instanceof is not
  // an object" if any code path still calls instanceof at the SDK module level.
  class FakeAPIError extends Error {
    status: number;
    constructor(msg: string, status: number) {
      super(msg);
      this.name = "APIError";
      this.status = status;
    }
  }

  // Must be a `function`, not an arrow: production code calls
  // `new Anthropic({...})`, and an arrow function has no [[Construct]] slot,
  // so vi.fn() wrapping one throws "is not a constructor".
  const MockAnthropic = vi.fn(function MockAnthropicClient() {
    return { messages: { create: messagesCreate } };
  }) as unknown as (new () => object) & { APIError: typeof FakeAPIError };
  MockAnthropic.APIError = FakeAPIError;

  return { default: MockAnthropic, APIError: FakeAPIError };
});

// server-only guard: stub so non-Next.js test env doesn't throw
vi.mock("server-only", () => ({}));

// Usage records go to Sentry.logger.info (src/lib/ai-usage.ts). Mocking it lets
// the tests read them, and keeps the real Sentry SDK from loading inside the
// first test's dynamic import, which takes seconds.
const loggerInfo = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  logger: { info: (...args: unknown[]) => loggerInfo(...args) },
}));

// ─────────────────────────────────────────────────────────────────────────────

describe("generateWeeklySummary — src/lib/anthropic.ts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    // Reset module cache so each test gets a fresh _client singleton and
    // picks up the current ANTHROPIC_API_KEY stub.
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── Missing API key ─────────────────────────────────────────────────────────

  it("returns null and warns when ANTHROPIC_API_KEY is not set", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/ANTHROPIC_API_KEY.*not set/i)
    );
    expect(messagesCreate).not.toHaveBeenCalled();
  });

  // ── Successful call ─────────────────────────────────────────────────────────

  it("returns the trimmed summary string on a successful API call", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "  Great week! You shipped 2 PRs.  " }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBe("Great week! You shipped 2 PRs.");
  });

  it("calls the SDK with the correct model", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const callArgs = messagesCreate.mock.calls[0][0];
    expect(callArgs.model).toBe("claude-haiku-4-5-20251001");
  });

  it("sends max_tokens ≤ 200 (enough for 2–3 sentences, not an essay)", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const callArgs = messagesCreate.mock.calls[0][0];
    expect(callArgs.max_tokens).toBeLessThanOrEqual(200);
    expect(callArgs.max_tokens).toBeGreaterThan(0);
  });

  // ── Prompt safety ───────────────────────────────────────────────────────────

  it("encodes metrics as structured JSON — user message is valid JSON", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const callArgs = messagesCreate.mock.calls[0][0];
    const userContent = callArgs.messages[0].content;
    expect(() => JSON.parse(userContent)).not.toThrow();
  });

  it("includes all key metrics in the JSON payload", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const callArgs = messagesCreate.mock.calls[0][0];
    const payload = JSON.parse(callArgs.messages[0].content);

    expect(payload.commits_this_week).toBe(12);
    expect(payload.commits_last_week).toBe(8);
    expect(payload.prs_merged_this_week).toBe(2);
    expect(payload.current_streak_days).toBe(7);
    expect(payload.top_repository).toBe("owner/devtrack");
    expect(payload.active_days_this_week).toBe(5);
  });

  it("tells the model how far into the week it is and that last week stops at the same point", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary({ ...VALID_METRICS, daysIntoWeek: 1 });

    const callArgs = messagesCreate.mock.calls[0][0];
    expect(JSON.parse(callArgs.messages[0].content).days_into_week).toBe(1);
    expect(callArgs.system).toContain("days_into_week");
    expect(callArgs.system).toContain("only up to the same point");
  });

  it("leaves out days_into_week when an older client doesn't send it", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const payload = JSON.parse(
      messagesCreate.mock.calls[0][0].messages[0].content
    );
    expect(payload).not.toHaveProperty("days_into_week");
  });

  it("preserves special characters in topRepo (no HTML encoding)", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const specialRepo = "owner/repo-with-chars <>&\"'";
    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary({ ...VALID_METRICS, topRepo: specialRepo });

    const callArgs = messagesCreate.mock.calls[0][0];
    const payload = JSON.parse(callArgs.messages[0].content);
    expect(payload.top_repository).toBe(specialRepo);
  });

  it("uses 'none' for topRepo when the value is null", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary({ ...VALID_METRICS, topRepo: null });

    const callArgs = messagesCreate.mock.calls[0][0];
    const payload = JSON.parse(callArgs.messages[0].content);
    expect(payload.top_repository).toBe("none");
  });

  // ── Malformed response ──────────────────────────────────────────────────────

  it("returns null when the API response has no text block", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "tool_use", id: "tu_1", name: "fn", input: {} }],
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
  });

  it("returns null when the text block contains only whitespace", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "   \n  " }],
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
  });

  it("returns null when content array is empty", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({ content: [] });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
  });

  // ── Retry logic ─────────────────────────────────────────────────────────────
  //
  // isRetryable() duck-types the error's .status property rather than using
  // instanceof, so these tests construct plain Error objects with a status
  // field — cleaner, avoids SDK constructor arity issues.

  function apiError(status: number, message = "error"): Error {
    return Object.assign(new Error(message), { status });
  }

  it("retries on 529 (overloaded) and succeeds on the second attempt", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});

    messagesCreate
      .mockRejectedValueOnce(apiError(529, "overloaded"))
      .mockResolvedValueOnce({
        content: [{ type: "text", text: "Retry succeeded." }],
      });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBe("Retry succeeded.");
    expect(messagesCreate).toHaveBeenCalledTimes(2);
  });

  it("retries on 503 (service unavailable) and succeeds on the second attempt", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});

    messagesCreate
      .mockRejectedValueOnce(apiError(503, "unavailable"))
      .mockResolvedValueOnce({
        content: [{ type: "text", text: "Back online." }],
      });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBe("Back online.");
    expect(messagesCreate).toHaveBeenCalledTimes(2);
  });

  it("does not retry on 401 (auth error) — bails immediately", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-bad-key");
    vi.spyOn(console, "error").mockImplementation(() => {});

    messagesCreate.mockRejectedValue(apiError(401, "auth error"));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
    expect(messagesCreate).toHaveBeenCalledTimes(1); // no retries
  });

  it("does not retry on 400 (bad request) — bails immediately", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});

    messagesCreate.mockRejectedValue(apiError(400, "bad request"));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
    expect(messagesCreate).toHaveBeenCalledTimes(1);
  });

  it("exhausts all retries (3 attempts) and returns null when overloaded persists", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    messagesCreate.mockRejectedValue(apiError(529, "overloaded"));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
    expect(messagesCreate).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
  });

  it("returns null on an unexpected network-level error", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});

    messagesCreate.mockRejectedValue(new Error("fetch failed"));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBeNull();
  });

  // ── Reply language ──────────────────────────────────────────────────────────

  it("keeps the English system prompt and token budget when no locale is given", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "Summary." }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);
    await generateWeeklySummary(VALID_METRICS, { locale: "en" });

    const [withoutLocale, withEnglish] = messagesCreate.mock.calls.map(
      (call) => call[0]
    );
    expect(withEnglish.system).toBe(withoutLocale.system);
    expect(withEnglish.max_tokens).toBe(withoutLocale.max_tokens);
    expect(withoutLocale.system).not.toMatch(/Write your entire reply in/);
  });

  it("asks for the reply in the user's language and raises the token budget", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: "सारांश।" }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);
    const result = await generateWeeklySummary(VALID_METRICS, {
      locale: "hi",
    });

    const [english, hindi] = messagesCreate.mock.calls.map((call) => call[0]);
    expect(result).toBe("सारांश।");
    expect(hindi.system).toContain(english.system);
    expect(hindi.system).toMatch(/Write your entire reply in Hindi \(हिन्दी\)/);
    expect(hindi.max_tokens).toBeGreaterThan(english.max_tokens);
    // Metrics stay in the JSON user message; only the instructions change.
    expect(hindi.messages).toEqual(english.messages);
  });
});

// ── Real SDK error shapes ─────────────────────────────────────────────────────
//
// The hand-built errors above carry a numeric `status`. Connection failures,
// timeouts and aborts from the real SDK do not: they are APIError subclasses
// with `status: undefined` and `name: "Error"`. These tests use the actual SDK
// classes so the retry policy is checked against what production throws.

describe("isRetryable — real @anthropic-ai/sdk errors", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  async function load() {
    const sdk =
      await vi.importActual<typeof import("@anthropic-ai/sdk")>(
        "@anthropic-ai/sdk"
      );
    const { isRetryable } = await import("@/lib/anthropic");
    return { sdk, isRetryable };
  }

  it("retries network failures (APIConnectionError)", async () => {
    const { sdk, isRetryable } = await load();
    const err = new sdk.APIConnectionError({ message: "fetch failed" });
    expect(err.name).not.toBe("AbortError");
    expect(isRetryable(err)).toBe(true);
  });

  it("retries request timeouts (APIConnectionTimeoutError)", async () => {
    const { sdk, isRetryable } = await load();
    expect(isRetryable(new sdk.APIConnectionTimeoutError())).toBe(true);
  });

  it("retries when our per-attempt timeout aborts the request (APIUserAbortError)", async () => {
    const { sdk, isRetryable } = await load();
    expect(isRetryable(new sdk.APIUserAbortError())).toBe(true);
  });

  it.each([408, 409, 429, 500, 502, 503, 504, 529])(
    "retries HTTP %i",
    async (status) => {
      const { sdk, isRetryable } = await load();
      expect(
        isRetryable(sdk.APIError.generate(status, {}, "err", new Headers()))
      ).toBe(true);
    }
  );

  it.each([400, 401, 403, 404, 422])(
    "does not retry HTTP %i",
    async (status) => {
      const { sdk, isRetryable } = await load();
      expect(
        isRetryable(sdk.APIError.generate(status, {}, "err", new Headers()))
      ).toBe(false);
    }
  );

  it("does not retry plain programming errors", async () => {
    const { isRetryable } = await load();
    expect(isRetryable(new TypeError("x is undefined"))).toBe(false);
    expect(isRetryable("not an error")).toBe(false);
  });
});

describe("generateWeeklySummary — retries real SDK connection errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("recovers after a transient connection error", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const sdk =
      await vi.importActual<typeof import("@anthropic-ai/sdk")>(
        "@anthropic-ai/sdk"
      );
    messagesCreate
      .mockRejectedValueOnce(
        new sdk.APIConnectionError({ message: "ECONNRESET" })
      )
      .mockResolvedValueOnce({
        content: [{ type: "text", text: "Recovered." }],
      });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const result = await generateWeeklySummary(VALID_METRICS);

    expect(result).toBe("Recovered.");
    expect(messagesCreate).toHaveBeenCalledTimes(2);
  });
});

// ── Usage records ─────────────────────────────────────────────────────────────

describe("generateWeeklySummary — usage records (src/lib/ai-usage.ts)", () => {
  const MODEL = "claude-haiku-4-5-20251001";
  const SUMMARY = "Solid week: 12 commits and 2 merged PRs.";

  function reply(overrides: Record<string, unknown> = {}) {
    return {
      model: MODEL,
      stop_reason: "end_turn",
      usage: { input_tokens: 180, output_tokens: 42 },
      content: [{ type: "text", text: SUMMARY }],
      ...overrides,
    };
  }

  function apiError(status: number): Error {
    return Object.assign(new Error(`HTTP ${status}`), { status });
  }

  function records(): Record<string, unknown>[] {
    return loggerInfo.mock.calls.map((call) => {
      expect(call[0]).toBe("ai.usage");
      return call[1] as Record<string, unknown>;
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    loggerInfo.mockReset();
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("records a successful attempt with the model, tokens and latency", async () => {
    messagesCreate.mockResolvedValue(reply());

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBe(SUMMARY);

    expect(records()).toEqual([
      {
        feature: "weekly_summary",
        provider: "anthropic",
        model: MODEL,
        attempt: 1,
        latency_ms: expect.any(Number),
        outcome: "success",
        input_tokens: 180,
        output_tokens: 42,
        stop_reason: "end_turn",
      },
    ]);
  });

  it("falls back to the requested model when the reply has no model or usage", async () => {
    messagesCreate.mockResolvedValue({
      content: [{ type: "text", text: SUMMARY }],
    });

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const [record] = records();
    expect(record).toMatchObject({ model: MODEL, outcome: "success" });
    expect(record).not.toHaveProperty("input_tokens");
    expect(record).not.toHaveProperty("stop_reason");
  });

  it.each(["max_tokens", "refusal"])(
    "records a %s reply as unusable, with its tokens",
    async (stopReason) => {
      messagesCreate.mockResolvedValue(reply({ stop_reason: stopReason }));

      const { generateWeeklySummary } = await import("@/lib/anthropic");
      expect(await generateWeeklySummary(VALID_METRICS)).toBeNull();

      expect(records()).toEqual([
        expect.objectContaining({
          outcome: "unusable",
          stop_reason: stopReason,
          input_tokens: 180,
          output_tokens: 42,
        }),
      ]);
    }
  );

  it("records an empty reply as unusable", async () => {
    messagesCreate.mockResolvedValue(
      reply({ content: [{ type: "text", text: "   " }] })
    );

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBeNull();

    expect(records()).toEqual([
      expect.objectContaining({ outcome: "unusable", stop_reason: "end_turn" }),
    ]);
  });

  it("records each attempt when a retry succeeds", async () => {
    messagesCreate
      .mockRejectedValueOnce(apiError(529))
      .mockResolvedValueOnce(reply());

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBe(SUMMARY);

    expect(records()).toEqual([
      expect.objectContaining({
        attempt: 1,
        outcome: "error",
        model: MODEL,
        error_kind: "http",
        error_status: 529,
      }),
      expect.objectContaining({ attempt: 2, outcome: "success" }),
    ]);
  });

  it("records a single error for a non-retryable failure", async () => {
    messagesCreate.mockRejectedValue(apiError(401));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBeNull();

    expect(records()).toEqual([
      expect.objectContaining({
        attempt: 1,
        outcome: "error",
        error_kind: "http",
        error_status: 401,
      }),
    ]);
  });

  it("records every attempt when all of them fail", async () => {
    messagesCreate.mockRejectedValue(apiError(529));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBeNull();

    expect(records().map((r) => [r.attempt, r.outcome])).toEqual([
      [1, "error"],
      [2, "error"],
      [3, "error"],
    ]);
  });

  it("records a network failure as a network error", async () => {
    messagesCreate.mockRejectedValue(
      Object.assign(new Error("fetch failed"), { status: undefined })
    );

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary(VALID_METRICS);

    const [first] = records();
    expect(first).toMatchObject({ outcome: "error", error_kind: "network" });
    expect(first).not.toHaveProperty("error_status");
  });

  it("records our own per-attempt timeout as a timeout, with its latency", async () => {
    vi.useFakeTimers();
    // The real SDK rejects with a connection-style abort error (status set
    // but undefined) when our AbortController fires.
    messagesCreate
      .mockImplementationOnce(
        (_body: unknown, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () =>
              reject(
                Object.assign(new Error("Request was aborted."), {
                  status: undefined,
                })
              )
            );
          })
      )
      .mockResolvedValueOnce(reply());

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    const pending = generateWeeklySummary(VALID_METRICS);
    await vi.runAllTimersAsync();
    expect(await pending).toBe(SUMMARY);

    const [timedOut, retried] = records();
    expect(timedOut).toMatchObject({
      attempt: 1,
      outcome: "error",
      error_kind: "timeout",
      latency_ms: 30_000,
    });
    expect(timedOut).not.toHaveProperty("error_status");
    expect(retried).toMatchObject({ attempt: 2, outcome: "success" });
  });

  it("still returns the summary when recording fails", async () => {
    loggerInfo.mockImplementation(() => {
      throw new Error("Sentry is down");
    });
    messagesCreate.mockResolvedValue(reply());

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS)).toBe(SUMMARY);
  });

  it("never records the prompt, the reply, the metrics or the API key", async () => {
    messagesCreate
      .mockRejectedValueOnce(apiError(529))
      .mockResolvedValueOnce(reply({ stop_reason: "max_tokens" }));

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    await generateWeeklySummary({
      ...VALID_METRICS,
      topRepo: "acme/secret-repo",
    });

    const all = records();
    expect(all).toHaveLength(2);
    const allowed = new Set([
      "feature",
      "provider",
      "model",
      "attempt",
      "latency_ms",
      "outcome",
      "input_tokens",
      "output_tokens",
      "stop_reason",
      "error_status",
      "error_kind",
    ]);
    for (const record of all) {
      for (const key of Object.keys(record)) expect(allowed).toContain(key);
      for (const value of Object.values(record)) {
        expect(["string", "number"]).toContain(typeof value);
      }
    }
    const logged = JSON.stringify(loggerInfo.mock.calls);
    expect(logged).not.toContain("acme/secret-repo");
    expect(logged).not.toContain(SUMMARY);
    expect(logged).not.toContain("sk-ant-test-key");
    expect(logged).not.toContain("commits_this_week");
    expect(logged).not.toContain("HTTP 529");
  });
});

describe("generateWeeklySummary — onAnswer option", () => {
  const SUMMARY = "Great week! You shipped 2 PRs.";

  function reply(overrides: Record<string, unknown> = {}) {
    return {
      model: "claude-haiku-4-5-20251001",
      stop_reason: "end_turn",
      usage: { input_tokens: 180, output_tokens: 42 },
      content: [{ type: "text", text: SUMMARY }],
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    loggerInfo.mockReset();
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls onAnswer once when a usable reply arrives", async () => {
    messagesCreate.mockResolvedValue(reply());
    const onAnswer = vi.fn();

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS, { onAnswer })).toBe(
      SUMMARY
    );
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it.each(["max_tokens", "refusal"])(
    "calls onAnswer for a %s reply, which is paid for but returns null",
    async (stopReason) => {
      messagesCreate.mockResolvedValue(reply({ stop_reason: stopReason }));
      const onAnswer = vi.fn();

      const { generateWeeklySummary } = await import("@/lib/anthropic");
      expect(
        await generateWeeklySummary(VALID_METRICS, { onAnswer })
      ).toBeNull();
      expect(onAnswer).toHaveBeenCalledTimes(1);
    }
  );

  it("calls onAnswer for an empty reply", async () => {
    messagesCreate.mockResolvedValue(
      reply({ content: [{ type: "text", text: "   " }] })
    );
    const onAnswer = vi.fn();

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS, { onAnswer })).toBeNull();
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it("does not call onAnswer when the request fails with an error", async () => {
    messagesCreate.mockRejectedValue(
      Object.assign(new Error("HTTP 401"), { status: 401 })
    );
    const onAnswer = vi.fn();

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS, { onAnswer })).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("does not call onAnswer when the API key is not set", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const onAnswer = vi.fn();

    const { generateWeeklySummary } = await import("@/lib/anthropic");
    expect(await generateWeeklySummary(VALID_METRICS, { onAnswer })).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
