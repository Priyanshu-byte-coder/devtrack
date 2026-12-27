import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiCacheKey,
  generateAndCache,
  getOrGenerate,
  keepBriefly,
  readAiCache,
  showOnce,
} from "@/lib/ai-cache";

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

beforeEach(() => {
  globalThis.metricsMemoryCache?.clear();
});

describe("aiCacheKey", () => {
  const request = {
    max_tokens: 300,
    messages: [{ role: "user", content: "hi" }],
  };

  it("is the same for the same request, whatever the key order", () => {
    expect(aiCacheKey("f", request)).toBe(
      aiCacheKey("f", {
        messages: [{ content: "hi", role: "user" }],
        max_tokens: 300,
      })
    );
  });

  it("changes when anything the model sees changes", () => {
    const base = aiCacheKey("f", request);
    expect(aiCacheKey("f", { ...request, max_tokens: 301 })).not.toBe(base);
    expect(
      aiCacheKey("f", {
        ...request,
        messages: [{ role: "user", content: "hi!" }],
      })
    ).not.toBe(base);
  });

  it("keeps features and users apart", () => {
    expect(aiCacheKey("a", request)).not.toBe(aiCacheKey("b", request));
    expect(aiCacheKey("f", request, "user-1")).not.toBe(
      aiCacheKey("f", request, "user-2")
    );
    expect(aiCacheKey("f", request, "user-1")).not.toBe(
      aiCacheKey("f", request)
    );
  });

  it("never puts the prompt itself in the key", () => {
    const key = aiCacheKey("f", { prompt: "secret repo name" }, "user-1");
    expect(key).not.toContain("secret");
    expect(key).toMatch(/^ai:v1:f:user-1:[0-9a-f]{64}$/);
  });
});

describe("getOrGenerate", () => {
  it("calls the provider once, then answers from the cache", async () => {
    const generate = vi.fn().mockResolvedValue("answer");
    const first = await getOrGenerate({ key: "k1", generate });
    const second = await getOrGenerate({ key: "k1", generate });

    expect(first).toEqual({ value: "answer", cached: false, refused: false });
    expect(second).toEqual({ value: "answer", cached: true, refused: false });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("never stores a null answer, so a failed call is retried next time", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("answer");

    expect((await getOrGenerate({ key: "k2", generate })).value).toBeNull();
    expect((await getOrGenerate({ key: "k2", generate })).value).toBe("answer");
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("stores nothing when the provider throws", async () => {
    const generate = vi.fn().mockRejectedValue(new Error("groq down"));
    await expect(getOrGenerate({ key: "k3", generate })).rejects.toThrow(
      "groq down"
    );
    expect(await readAiCache("k3")).toBeNull();
  });

  it("shares one provider call between identical requests in flight", async () => {
    let release!: (value: string) => void;
    const generate = vi.fn(
      () => new Promise<string>((resolve) => (release = resolve))
    );

    const a = getOrGenerate({ key: "k4", generate });
    const b = getOrGenerate({ key: "k4", generate });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    release("answer");

    expect((await a).value).toBe("answer");
    expect((await b).value).toBe("answer");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("charges quota once for identical requests sharing a provider call", async () => {
    let release!: (value: string) => void;
    const generate = vi.fn(
      () => new Promise<string>((resolve) => (release = resolve))
    );
    const allowCall = vi.fn(async () => true);

    const first = getOrGenerate({ key: "shared-quota", generate, allowCall });
    const second = getOrGenerate({ key: "shared-quota", generate, allowCall });

    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    release("answer");

    expect((await first).value).toBe("answer");
    expect((await second).value).toBe("answer");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(allowCall).toHaveBeenCalledTimes(1);
  });

  it("lets another user start a shared request after the first user's quota is refused", async () => {
    let denyFirst!: (allowed: boolean) => void;
    const firstAllowance = vi.fn(
      () => new Promise<boolean>((resolve) => (denyFirst = resolve))
    );
    const secondAllowance = vi.fn(async () => true);
    const generate = vi.fn(async () => "answer");

    const first = getOrGenerate({
      key: "public-request",
      generate,
      allowCall: firstAllowance,
    });
    await vi.waitFor(() => expect(firstAllowance).toHaveBeenCalledTimes(1));
    const second = getOrGenerate({
      key: "public-request",
      generate,
      allowCall: secondAllowance,
    });
    // Let the second caller join the first caller's pending admission.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(secondAllowance).not.toHaveBeenCalled();
    denyFirst(false);

    expect(await first).toEqual({
      value: null,
      cached: false,
      refused: true,
    });
    expect((await second).value).toBe("answer");
    expect(secondAllowance).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("admits different requests separately", async () => {
    const allowCall = vi.fn(async () => true);
    const generate = vi.fn(async () => "answer");

    await Promise.all([
      getOrGenerate({ key: "request-a", generate, allowCall }),
      getOrGenerate({ key: "request-b", generate, allowCall }),
    ]);

    expect(allowCall).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("shares a failed call without caching it, then admits a retry", async () => {
    let fail!: (reason: Error) => void;
    const generate = vi.fn(
      () => new Promise<string>((_resolve, reject) => (fail = reject))
    );
    const allowCall = vi.fn(async () => true);

    const first = getOrGenerate({ key: "failed-request", generate, allowCall });
    const second = getOrGenerate({
      key: "failed-request",
      generate,
      allowCall,
    });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    fail(new Error("provider unavailable"));

    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(allowCall).toHaveBeenCalledTimes(1);
    expect(await readAiCache("failed-request")).toBeNull();

    const retry = await getOrGenerate({
      key: "failed-request",
      generate: async () => "recovered",
      allowCall,
    });
    expect(retry.value).toBe("recovered");
    expect(allowCall).toHaveBeenCalledTimes(2);
  });

  it("refresh skips the stored answer but saves the new one", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce("old")
      .mockResolvedValueOnce("new");

    await getOrGenerate({ key: "k5", generate });
    const refreshed = await getOrGenerate({
      key: "k5",
      generate,
      refresh: true,
    });
    const after = await getOrGenerate({ key: "k5", generate });

    expect(refreshed).toEqual({ value: "new", cached: false, refused: false });
    expect(after).toEqual({ value: "new", cached: true, refused: false });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("showOnce gives every caller in flight the value, marks it ephemeral, and stores nothing", async () => {
    let release!: (value: ReturnType<typeof showOnce<string>>) => void;
    const generate = vi.fn(
      () =>
        new Promise<ReturnType<typeof showOnce<string>>>(
          (resolve) => (release = resolve)
        )
    );

    const a = getOrGenerate<string>({ key: "k7", generate });
    const b = getOrGenerate<string>({ key: "k7", generate });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    release(showOnce("cut off."));

    expect(await a).toEqual({
      value: "cut off.",
      cached: false,
      refused: false,
      ephemeral: true,
    });
    expect(await b).toEqual({
      value: "cut off.",
      cached: false,
      refused: false,
      ephemeral: true,
    });
    expect(await readAiCache("k7")).toBeNull();
  });

  it("asks allowCall only when a provider call is needed", async () => {
    const allowCall = vi.fn(async () => true);
    const generate = vi.fn(async () => "answer");

    await getOrGenerate({ key: "k8", generate, allowCall });
    await getOrGenerate({ key: "k8", generate, allowCall });

    expect(allowCall).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("makes no call and stores nothing when allowCall says no", async () => {
    const generate = vi.fn(async () => "answer");

    const result = await getOrGenerate({
      key: "k9",
      generate,
      allowCall: async () => false,
    });

    expect(result).toEqual({ value: null, cached: false, refused: true });
    expect(generate).not.toHaveBeenCalled();
    expect(await readAiCache("k9")).toBeNull();
  });

  it("generateAndCache stores structured values as they are", async () => {
    const report = { archetype: "Night Owl", strengths: ["focus"] };
    await generateAndCache("k6", async () => report);
    expect(await readAiCache("k6")).toEqual(report);
  });
});

describe("keepBriefly", () => {
  const MINUTE = 60 * 1000;
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stores the answer for 10 minutes and reports it as ephemeral", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(keepBriefly("stand-in"))
      .mockResolvedValueOnce("preferred");

    expect(await getOrGenerate({ key: "b1", generate })).toEqual({
      value: "stand-in",
      cached: false,
      refused: false,
      ephemeral: true,
    });

    // Reused, and still flagged so a caller's own cache keeps it briefly too.
    later(9 * MINUTE);
    expect(await getOrGenerate({ key: "b1", generate })).toEqual({
      value: "stand-in",
      cached: true,
      refused: false,
      ephemeral: true,
    });
    expect(await readAiCache("b1")).toBe("stand-in");

    later(2 * MINUTE);
    expect(await getOrGenerate({ key: "b1", generate })).toEqual({
      value: "preferred",
      cached: false,
      refused: false,
    });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it.each([
    [30 * 60, 30 * MINUTE],
    [5 * 60 * 60, 60 * MINUTE], // clamped to an hour
    [5, 1 * MINUTE], // clamped to a minute
  ])(
    "keeps it for briefTtlSeconds=%s, clamped to 1-60 minutes",
    async (ttl, keptMs) => {
      const generate = vi.fn(async () => keepBriefly("stand-in"));
      await getOrGenerate({ key: `b-${ttl}`, generate, briefTtlSeconds: ttl });

      later(keptMs - 1000);
      await getOrGenerate({ key: `b-${ttl}`, generate, briefTtlSeconds: ttl });
      expect(generate).toHaveBeenCalledTimes(1);

      later(2000);
      await getOrGenerate({ key: `b-${ttl}`, generate, briefTtlSeconds: ttl });
      expect(generate).toHaveBeenCalledTimes(2);
    }
  );

  it("is not served past its expiry even when a cache copy outlives it", async () => {
    // A Redis hit is copied into memory for the full 7 days: the entry's own
    // expiry must still win.
    await getOrGenerate({
      key: "b2",
      generate: async () => keepBriefly("old"),
    });
    const entry = globalThis.metricsMemoryCache?.get("b2");
    expect(entry).toBeDefined();
    entry!.expiresAt = Date.now() + 7 * 24 * 60 * MINUTE;

    later(11 * MINUTE);
    expect(await readAiCache("b2")).toBeNull();
    const fresh = await getOrGenerate({
      key: "b2",
      generate: async () => "new",
    });
    expect(fresh).toEqual({ value: "new", cached: false, refused: false });
  });

  it("stores nothing for a null answer", async () => {
    const result = await getOrGenerate({
      key: "b3",
      generate: async () => keepBriefly<string>(null),
    });
    expect(result).toEqual({ value: null, cached: false, refused: false });
    expect(await readAiCache("b3")).toBeNull();
  });

  it("concurrent identical requests share one call", async () => {
    let resolve!: (v: ReturnType<typeof keepBriefly<string>>) => void;
    const generate = vi.fn(
      () =>
        new Promise<ReturnType<typeof keepBriefly<string>>>(
          (r) => (resolve = r)
        )
    );
    const both = Promise.all([
      getOrGenerate({ key: "b4", generate }),
      getOrGenerate({ key: "b4", generate }),
    ]);
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    resolve(keepBriefly("shared"));
    const [a, b] = await both;
    expect(a.value).toBe("shared");
    expect(b.value).toBe("shared");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("leaves showOnce as it was: shown, never stored", async () => {
    await getOrGenerate({
      key: "b5",
      generate: async () => showOnce("cut off"),
    });
    expect(await readAiCache("b5")).toBeNull();
  });
});
