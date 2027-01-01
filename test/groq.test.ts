import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

// ai-usage.ts sends its records through Sentry's logger. Mocked so tests can
// read them, and so they don't load the real (slow) SDK.
const loggerInfo = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ logger: { info: loggerInfo } }));

/**
 * The real client, with a feature name filled in: every call has to give one,
 * but only the usage record tests care which.
 */
async function loadGroq() {
  const { groqChatCompletion } = await import("@/lib/groq");
  type Args = Parameters<typeof groqChatCompletion>;
  return (request: Args[0], init: Partial<Args[1]> = {}) =>
    groqChatCompletion(request, { feature: "ai_mentor", ...init });
}

const notFound = () =>
  new Response(
    JSON.stringify({
      error: { code: "model_not_found", message: "The model does not exist" },
    }),
    { status: 404 }
  );
const rateLimited = () =>
  new Response(
    JSON.stringify({
      error: { code: "rate_limit_exceeded", message: "Rate limit reached" },
    }),
    { status: 429, headers: { "retry-after": "7" } }
  );
const serverError = (status: number) =>
  new Response(
    JSON.stringify({
      error: { type: "internal_server_error", message: "Service Unavailable" },
    }),
    { status }
  );
const ok = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] }));
const bodyOf = (call: unknown[]) =>
  JSON.parse(String((call[1] as RequestInit).body));
const modelOf = (call: unknown[]) => bodyOf(call).model;

describe("groqChatCompletion", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    delete process.env.GROQ_MODEL;
  });

  it("falls back to the next model when one is unavailable, then remembers it", async () => {
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.ok).toBe(true);
    const fallback = modelOf(fetchMock.mock.calls[1]);
    expect(fallback).not.toBe(modelOf(fetchMock.mock.calls[0]));

    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(modelOf(fetchMock.mock.calls[2])).toBe(fallback);
  });

  it("skips a model the project has blocked and uses the next one", async () => {
    const blocked = new Response(
      JSON.stringify({
        error: {
          message:
            "The model `llama-3.3-70b-versatile` is blocked at the project level.",
          type: "permissions_error",
          code: "model_permission_blocked_project",
        },
      }),
      { status: 403 }
    );
    fetchMock.mockResolvedValueOnce(blocked).mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("does not treat other 403s as a blocked model", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Access denied. Please check your network settings.",
          },
        }),
        { status: 403 }
      )
    );
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry other failures", async () => {
    fetchMock.mockResolvedValue(new Response("bad key", { status: 401 }));
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks gpt-oss models for low reasoning effort so reasoning can't use up max_tokens", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    fetchMock.mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(bodyOf(fetchMock.mock.calls[0]).reasoning_effort).toBe("low");
  });

  it("keeps a reasoning effort the caller chose", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    fetchMock.mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
      reasoning_effort: "high",
    });
    expect(bodyOf(fetchMock.mock.calls[0]).reasoning_effort).toBe("high");
  });

  it("doesn't send reasoning_effort to models that don't take it", async () => {
    process.env.GROQ_MODEL = "qwen/qwen3.8-27b";
    fetchMock.mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(bodyOf(fetchMock.mock.calls[0])).not.toHaveProperty(
      "reasoning_effort"
    );
  });

  it("tries GROQ_MODEL first", async () => {
    process.env.GROQ_MODEL = "custom-model";
    fetchMock.mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(modelOf(fetchMock.mock.calls[0])).toBe("custom-model");
  });

  it("falls back to the next model when one is rate limited", async () => {
    fetchMock.mockResolvedValueOnce(rateLimited()).mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("keeps the preferred model first after a rate limit", async () => {
    fetchMock.mockResolvedValueOnce(rateLimited()).mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("returns the 429 with its Retry-After when every model is rate limited", async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("tries Groq's production models before the preview one", async () => {
    // Llama 3.3 70B and 3.1 8B were shut down, so a default list that still
    // named them had one working model and no fallback for a 429.
    fetchMock.mockImplementation(async () => rateLimited());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "qwen/qwen3.8-27b",
    ]);
  });

  it.each([500, 502, 503])(
    "falls back to the next model on a %i server error",
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(serverError(status))
        .mockResolvedValue(ok());
      const groqChatCompletion = await loadGroq();

      const res = await groqChatCompletion({
        messages: [{ role: "user", content: "x" }],
      });
      expect(res.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
        modelOf(fetchMock.mock.calls[0])
      );
    }
  );

  it("keeps the preferred model first after a server error", async () => {
    fetchMock.mockResolvedValueOnce(serverError(503)).mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("returns the last server error after trying each model once", async () => {
    fetchMock.mockImplementation(async () => serverError(503));
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const models = fetchMock.mock.calls.map(modelOf);
    expect(new Set(models).size).toBe(3);
  });

  it("stops trying models once the caller's timeout fires", async () => {
    const controller = new AbortController();
    // Like the real fetch, reject straight away once the signal is aborted.
    fetchMock.mockImplementation(async (_url, init: RequestInit) => {
      if (init.signal?.aborted) throw init.signal.reason;
      controller.abort(new DOMException("timed out", "TimeoutError"));
      return serverError(503);
    });
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion(
        { messages: [{ role: "user", content: "x" }] },
        { signal: controller.signal }
      )
    ).rejects.toThrow("timed out");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to the next model on a transient network error", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("keeps the preferred model first after a transient network error", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValue(ok());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("throws the last network error after trying each model once when all reject", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("net-1"))
      .mockRejectedValueOnce(new Error("net-2"))
      .mockRejectedValueOnce(new Error("net-3"));
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion({ messages: [{ role: "user", content: "x" }] })
    ).rejects.toThrow("net-3");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(new Set(fetchMock.mock.calls.map(modelOf)).size).toBe(3);
  });

  it("stops immediately when the caller's signal aborts during fetch", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      controller.abort(new DOMException("aborted", "AbortError"));
      throw controller.signal.reason;
    });
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion(
        { messages: [{ role: "user", content: "x" }] },
        { signal: controller.signal }
      )
    ).rejects.toThrow("aborted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces the final failure cleanly across mixed response and network errors", async () => {
    fetchMock
      .mockResolvedValueOnce(notFound())
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockRejectedValueOnce(new Error("network down"));
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion({ messages: [{ role: "user", content: "x" }] })
    ).rejects.toThrow("network down");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockReset();
    fetchMock
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValue(rateLimited());
    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "y" }],
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7");
  });

  // A key that can only use some candidate models gets model_not_found from
  // the others on every call. That must not hide the real failure.
  it.each([
    ["404, 429, 404", [notFound, rateLimited, notFound]],
    ["429, 404, 404", [rateLimited, notFound, notFound]],
  ] as const)(
    "returns the 429 with its Retry-After when the other models are unavailable (%s)",
    async (_order, responses) => {
      for (const make of responses) fetchMock.mockResolvedValueOnce(make());
      const groqChatCompletion = await loadGroq();

      const res = await groqChatCompletion({
        messages: [{ role: "user", content: "x" }],
      });
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("7");
      expect(fetchMock).toHaveBeenCalledTimes(3);
    }
  );

  it("returns the server error when the models after it are unavailable", async () => {
    fetchMock
      .mockResolvedValueOnce(serverError(503))
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(notFound());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(503);
  });

  it("returns the last temporary failure when several came before an unavailable model", async () => {
    fetchMock
      .mockResolvedValueOnce(serverError(503))
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValueOnce(notFound());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7");
  });

  it("throws the network error when the models after it are unavailable", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(notFound());
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion({ messages: [{ role: "user", content: "x" }] })
    ).rejects.toThrow("socket hang up");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("still returns model_not_found when every model is unavailable", async () => {
    fetchMock.mockImplementation(async () => notFound());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("model_not_found");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("isTemporaryFallback", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    delete process.env.GROQ_MODEL;
  });

  async function complete() {
    const groqChatCompletion = await loadGroq();
    const { isTemporaryFallback } = await import("@/lib/groq-response");
    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    return { res, temporary: isTemporaryFallback(res) };
  }

  it("does not mark an answer from the preferred model", async () => {
    fetchMock.mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(temporary).toBe(false);
  });

  it.each([
    ["a rate limit", rateLimited],
    ["a server error", () => serverError(503)],
  ])("marks a fallback answer after %s", async (_label, failure) => {
    fetchMock.mockResolvedValueOnce(failure()).mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(temporary).toBe(true);
  });

  it("marks a fallback answer after a network error", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(ok());
    const { temporary } = await complete();
    expect(temporary).toBe(true);
  });

  it("does not mark a fallback from a model that is gone for good", async () => {
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(temporary).toBe(false);
  });

  it("does not mark a fallback from a model the project has blocked", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: "model_permission_blocked_project" },
          }),
          { status: 403 }
        )
      )
      .mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(temporary).toBe(false);
  });

  it("does not mark a 403 that isn't about the model (no fallback happens)", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Access denied" } }), {
        status: 403,
      })
    );
    const { res, temporary } = await complete();
    expect(res.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(temporary).toBe(false);
  });

  it("marks the answer when a rate limited model is followed by a retired one", async () => {
    fetchMock
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValueOnce(notFound())
      .mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(temporary).toBe(true);
  });

  it("marks the answer when a retired model is followed by a rate limited one", async () => {
    fetchMock
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValue(ok());
    const { res, temporary } = await complete();
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(temporary).toBe(true);
  });

  it("does not mark the failure returned when every model is rate limited", async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { res, temporary } = await complete();
    expect(res.status).toBe(429);
    expect(temporary).toBe(false);
  });

  it("does not mark the next answer once the preferred model is back", async () => {
    // A new Response per call, like the real fetch.
    fetchMock
      .mockResolvedValueOnce(rateLimited())
      .mockImplementation(async () => ok());
    expect((await complete()).temporary).toBe(true);
    const groqChatCompletion = await loadGroq();
    const { isTemporaryFallback } = await import("@/lib/groq-response");
    const next = await groqChatCompletion({
      messages: [{ role: "user", content: "y" }],
    });
    expect(isTemporaryFallback(next)).toBe(false);
  });
});

describe("groqChatCompletion usage records (src/lib/ai-usage.ts)", () => {
  const PRIMARY = "openai/gpt-oss-120b";
  const SECOND = "openai/gpt-oss-20b";
  const request = {
    messages: [{ role: "user" as const, content: "SECRET-PROMPT" }],
  };

  /** A completion as Groq sends it, with its model, tokens and finish reason. */
  const completion = ({
    model = PRIMARY,
    content = "SECRET-REPLY" as string | null,
    finish_reason = "stop",
  } = {}) =>
    Response.json({
      model,
      choices: [{ message: { content }, finish_reason }],
      usage: { prompt_tokens: 210, completion_tokens: 64, total_tokens: 274 },
    });

  const records = () =>
    loggerInfo.mock.calls.map(([message, attributes]) => {
      expect(message).toBe("ai.usage");
      return attributes as Record<string, unknown>;
    });

  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    loggerInfo.mockReset();
    vi.stubEnv("GROQ_MODEL", "");
    vi.stubEnv("GROQ_API_KEY", "SECRET-KEY");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("records what an answer cost, and leaves the reply for the caller to read", async () => {
    fetchMock.mockResolvedValue(completion());
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion(request, { feature: "personality" });

    expect(records()).toEqual([
      {
        feature: "personality",
        provider: "groq",
        model: PRIMARY,
        attempt: 1,
        latency_ms: expect.any(Number),
        outcome: "success",
        input_tokens: 210,
        output_tokens: 64,
        stop_reason: "stop",
      },
    ]);
    expect((await res.json()).choices[0].message.content).toBe("SECRET-REPLY");
  });

  it("records a rate limited model and the fallback that answered as two attempts", async () => {
    fetchMock
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValue(completion({ model: SECOND }));
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    expect(records()).toEqual([
      {
        feature: "ai_mentor",
        provider: "groq",
        model: PRIMARY,
        attempt: 1,
        latency_ms: expect.any(Number),
        outcome: "error",
        error_kind: "http",
        error_status: 429,
      },
      expect.objectContaining({
        model: SECOND,
        attempt: 2,
        outcome: "success",
        input_tokens: 210,
      }),
    ]);
  });

  it("times each attempt on its own, including reading the reply", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);
    fetchMock
      .mockImplementationOnce(async () => {
        wait(300);
        return rateLimited();
      })
      .mockImplementationOnce(async () => {
        wait(1200);
        const body = await completion().text();
        // The body arrives 50 ms after the headers.
        return new Response(
          new ReadableStream({
            pull(stream) {
              wait(50);
              stream.enqueue(new TextEncoder().encode(body));
              stream.close();
            },
          })
        );
      });
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    expect(records().map((r) => r.latency_ms)).toEqual([300, 1250]);
  });

  it.each([
    ["a retired model", notFound, 404],
    ["a server error", () => serverError(503), 503],
  ])(
    "records %s before the next model answers",
    async (_label, fail, status) => {
      fetchMock.mockResolvedValueOnce(fail()).mockResolvedValue(completion());
      const groqChatCompletion = await loadGroq();

      await groqChatCompletion(request);

      expect(records()).toMatchObject([
        {
          attempt: 1,
          outcome: "error",
          error_kind: "http",
          error_status: status,
        },
        { attempt: 2, outcome: "success" },
      ]);
    }
  );

  it("adds a single record for a failure that isn't retried", async () => {
    fetchMock.mockResolvedValue(new Response("bad key", { status: 401 }));
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    expect(records()).toMatchObject([
      { attempt: 1, outcome: "error", error_kind: "http", error_status: 401 },
    ]);
  });

  it("records every model when they all fail", async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    expect(records().map((r) => [r.attempt, r.model, r.outcome])).toEqual([
      [1, PRIMARY, "error"],
      [2, SECOND, "error"],
      [3, "qwen/qwen3.8-27b", "error"],
    ]);
  });

  it("records a network error, which has no status", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(completion());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    const [failed, answered] = records();
    expect(failed).toMatchObject({ outcome: "error", error_kind: "network" });
    expect(failed).not.toHaveProperty("error_status");
    expect(answered).toMatchObject({ attempt: 2, outcome: "success" });
  });

  it("records a call stopped by the caller's deadline as a timeout", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      controller.abort(new DOMException("timed out", "TimeoutError"));
      throw controller.signal.reason;
    });
    const groqChatCompletion = await loadGroq();

    await expect(
      groqChatCompletion(request, { signal: controller.signal })
    ).rejects.toThrow("timed out");

    expect(records()).toMatchObject([
      { attempt: 1, outcome: "error", error_kind: "timeout" },
    ]);
  });

  it("records a reply that breaks off mid-body as a network error, and lets the caller's read fail", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream({
          pull(stream) {
            stream.error(new TypeError("terminated"));
          },
        })
      )
    );
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion(request);

    expect(records()).toMatchObject([
      { attempt: 1, outcome: "error", error_kind: "network" },
    ]);
    await expect(res.json()).rejects.toThrow("terminated");
  });

  it.each([
    ["cut off at max_tokens", { finish_reason: "length" }, "length"],
    ["empty", { content: "  " }, "stop"],
    ["missing its text", { content: null }, "stop"],
  ])(
    "records a reply that is %s as unusable, with the tokens it cost",
    async (_label, reply, stop_reason) => {
      fetchMock.mockResolvedValue(completion(reply));
      const groqChatCompletion = await loadGroq();

      await groqChatCompletion(request);

      expect(records()).toMatchObject([
        {
          outcome: "unusable",
          stop_reason,
          input_tokens: 210,
          output_tokens: 64,
        },
      ]);
    }
  );

  it("records a 200 that isn't a completion as unusable, under the model asked for", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>"));
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    const [record] = records();
    expect(record).toMatchObject({ model: PRIMARY, outcome: "unusable" });
    expect(record).not.toHaveProperty("input_tokens");
  });

  it("still returns the reply when recording fails", async () => {
    loggerInfo.mockImplementation(() => {
      throw new Error("Sentry is down");
    });
    fetchMock
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValue(completion({ model: SECOND }));
    const groqChatCompletion = await loadGroq();

    const res = await groqChatCompletion(request);

    expect((await res.json()).model).toBe(SECOND);
  });

  it("never records the prompt, the reply, the key or an error message", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("SECRET-ERROR"))
      .mockResolvedValueOnce(new Response("SECRET-BODY", { status: 503 }))
      .mockResolvedValue(completion());
    const groqChatCompletion = await loadGroq();

    await groqChatCompletion(request);

    expect(records()).toHaveLength(3);
    expect(JSON.stringify(loggerInfo.mock.calls)).not.toContain("SECRET");
  });
});
