import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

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

  afterEach(() => {
    vi.useRealTimers();
  });

  it("falls back to the next model when one is unavailable, then remembers it", async () => {
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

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
    const { groqChatCompletion } = await import("@/lib/groq");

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
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry other failures", async () => {
    fetchMock.mockResolvedValue(new Response("bad key", { status: 401 }));
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks gpt-oss models for low reasoning effort so reasoning can't use up max_tokens", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    fetchMock.mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(bodyOf(fetchMock.mock.calls[0]).reasoning_effort).toBe("low");
  });

  it("keeps a reasoning effort the caller chose", async () => {
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    fetchMock.mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
      reasoning_effort: "high",
    });
    expect(bodyOf(fetchMock.mock.calls[0]).reasoning_effort).toBe("high");
  });

  it("doesn't send reasoning_effort to models that don't take it", async () => {
    process.env.GROQ_MODEL = "llama-3.3-70b-versatile";
    fetchMock.mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(bodyOf(fetchMock.mock.calls[0])).not.toHaveProperty(
      "reasoning_effort"
    );
  });

  it("tries GROQ_MODEL first", async () => {
    process.env.GROQ_MODEL = "custom-model";
    fetchMock.mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    expect(modelOf(fetchMock.mock.calls[0])).toBe("custom-model");
  });

  it("falls back to the next model when one is rate limited", async () => {
    fetchMock.mockResolvedValueOnce(rateLimited()).mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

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
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("returns the 429 with its Retry-After when every model is rate limited", async () => {
    fetchMock.mockImplementation(async () => rateLimited());
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([500, 502, 503])(
    "falls back to the next model on a %i server error",
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(serverError(status))
        .mockResolvedValue(ok());
      const { groqChatCompletion } = await import("@/lib/groq");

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
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({ messages: [{ role: "user", content: "x" }] });
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("returns the last server error after trying each model once", async () => {
    fetchMock.mockImplementation(async () => serverError(503));
    const { groqChatCompletion } = await import("@/lib/groq");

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
    const { groqChatCompletion } = await import("@/lib/groq");

    await expect(
      groqChatCompletion(
        { messages: [{ role: "user", content: "x" }] },
        { signal: controller.signal }
      )
    ).rejects.toThrow("timed out");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to the next model when fetch rejects with a network error", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
      modelOf(fetchMock.mock.calls[0])
    );

    // Transient network errors keep the preferred model first on the next call.
    await groqChatCompletion({ messages: [{ role: "user", content: "y" }] });
    expect(modelOf(fetchMock.mock.calls[2])).toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("returns 503 when every candidate throws a transient network error", async () => {
    fetchMock.mockRejectedValue(new TypeError("socket hang up"));
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
    });
    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("falls back to the next model when a single attempt stalls past attemptTimeoutMs", async () => {
    vi.useFakeTimers();
    const outer = new AbortController();
    fetchMock
      .mockImplementationOnce((_url, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        });
      })
      .mockResolvedValueOnce(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    const pending = groqChatCompletion(
      { messages: [{ role: "user", content: "x" }] },
      { signal: outer.signal, attemptTimeoutMs: 50 }
    );
    await vi.advanceTimersByTimeAsync(60);

    const res = await pending;
    expect(res.ok).toBe(true);
    expect(outer.signal.aborted).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(modelOf(fetchMock.mock.calls[1])).not.toBe(
      modelOf(fetchMock.mock.calls[0])
    );
  });

  it("stops immediately when the caller's signal aborts during a fetch rejection", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      const reason = new DOMException("caller cancelled", "AbortError");
      controller.abort(reason);
      throw reason;
    });
    const { groqChatCompletion } = await import("@/lib/groq");

    await expect(
      groqChatCompletion(
        { messages: [{ role: "user", content: "x" }] },
        { signal: controller.signal }
      )
    ).rejects.toThrow("caller cancelled");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("probes the preferred model again after the unavailable-model cache TTL expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValue(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    await groqChatCompletion({
      messages: [{ role: "user", content: "first" }],
    });
    const primary = modelOf(fetchMock.mock.calls[0]);
    const fallback = modelOf(fetchMock.mock.calls[1]);
    expect(fallback).not.toBe(primary);

    await groqChatCompletion({
      messages: [{ role: "user", content: "during-ttl" }],
    });
    expect(modelOf(fetchMock.mock.calls[2])).toBe(fallback);

    await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
    await groqChatCompletion({
      messages: [{ role: "user", content: "after-ttl" }],
    });
    expect(modelOf(fetchMock.mock.calls[3])).toBe(primary);
  });

  it("falls back when a reasoning candidate exhausts max_tokens with empty content", async () => {
    const emptyLengthOk = () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "" }, finish_reason: "length" }],
        })
      );
    fetchMock
      .mockResolvedValueOnce(emptyLengthOk())
      .mockResolvedValueOnce(ok());
    const { groqChatCompletion } = await import("@/lib/groq");

    const res = await groqChatCompletion({
      messages: [{ role: "user", content: "x" }],
      max_tokens: 300,
    });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await res.json()).toEqual({
      choices: [{ message: { content: "hi" } }],
    });
  });
});
