import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiCacheKey,
  generateAndCache,
  getOrGenerate,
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

  it("showOnce gives every caller in flight the value and stores nothing", async () => {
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

    expect((await a).value).toBe("cut off.");
    expect((await b).value).toBe("cut off.");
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

  it("calls allowCall once when concurrent requests coalesce onto one flight", async () => {
    let releaseAllow!: (ok: boolean) => void;
    let releaseGen!: (value: string) => void;
    const allowCall = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          releaseAllow = resolve;
        })
    );
    const generate = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseGen = resolve;
        })
    );

    const reqA = getOrGenerate({ key: "k10", generate, allowCall });
    const reqB = getOrGenerate({ key: "k10", generate, allowCall });
    const reqC = getOrGenerate({ key: "k10", generate, allowCall });

    await vi.waitFor(() => expect(allowCall).toHaveBeenCalledTimes(1));
    releaseAllow(true);

    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    releaseGen("shared-answer");

    const [a, b, c] = await Promise.all([reqA, reqB, reqC]);
    expect(a).toEqual({
      value: "shared-answer",
      cached: false,
      refused: false,
    });
    expect(b).toEqual({
      value: "shared-answer",
      cached: false,
      refused: false,
    });
    expect(c).toEqual({
      value: "shared-answer",
      cached: false,
      refused: false,
    });
    expect(allowCall).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("does not refuse a concurrent caller joining an already-admitted flight", async () => {
    let releaseGen!: (value: string) => void;
    const allowFirst = vi.fn(async () => true);
    const allowSecond = vi.fn(async () => false);
    const generate = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseGen = resolve;
        })
    );

    const first = getOrGenerate({
      key: "k11",
      generate,
      allowCall: allowFirst,
    });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));

    const second = getOrGenerate({
      key: "k11",
      generate,
      allowCall: allowSecond,
    });
    releaseGen("coalesced");

    expect(await first).toEqual({
      value: "coalesced",
      cached: false,
      refused: false,
    });
    expect(await second).toEqual({
      value: "coalesced",
      cached: false,
      refused: false,
    });
    expect(allowFirst).toHaveBeenCalledTimes(1);
    expect(allowSecond).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("does not poison the key when allowCall refuses the first request", async () => {
    let releaseAllow!: (ok: boolean) => void;
    const allowFirst = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          releaseAllow = resolve;
        })
    );
    const allowSecond = vi.fn(async () => true);
    const generate = vi.fn(async () => "recovered");

    const first = getOrGenerate({
      key: "k12",
      generate,
      allowCall: allowFirst,
    });
    const second = getOrGenerate({
      key: "k12",
      generate,
      allowCall: allowSecond,
    });

    await vi.waitFor(() => expect(allowFirst).toHaveBeenCalledTimes(1));
    releaseAllow(false);

    expect(await first).toEqual({ value: null, cached: false, refused: true });
    expect(await second).toEqual({
      value: "recovered",
      cached: false,
      refused: false,
    });
    expect(allowSecond).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);

    const third = await getOrGenerate({
      key: "k12",
      generate,
      allowCall: allowSecond,
    });
    expect(third).toEqual({
      value: "recovered",
      cached: true,
      refused: false,
    });
    expect(allowSecond).toHaveBeenCalledTimes(1);
  });

  it("cleans up flights after rejected, null, and showOnce generations", async () => {
    let rejectFirst!: (err: Error) => void;
    const generate = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(showOnce("once."))
      .mockResolvedValueOnce("final");
    const allowCall = vi.fn(async () => true);

    const a = getOrGenerate({ key: "k13", generate, allowCall });
    const b = getOrGenerate({ key: "k13", generate, allowCall });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    rejectFirst(new Error("boom"));
    await expect(a).rejects.toThrow("boom");
    await expect(b).rejects.toThrow("boom");

    expect(await getOrGenerate({ key: "k13", generate, allowCall })).toEqual({
      value: null,
      cached: false,
      refused: false,
    });
    expect(await getOrGenerate({ key: "k13", generate, allowCall })).toEqual({
      value: "once.",
      cached: false,
      refused: false,
    });
    expect(await getOrGenerate({ key: "k13", generate, allowCall })).toEqual({
      value: "final",
      cached: false,
      refused: false,
    });
    expect(allowCall).toHaveBeenCalledTimes(4);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("generateAndCache stores structured values as they are", async () => {
    const report = { archetype: "Night Owl", strengths: ["focus"] };
    await generateAndCache("k6", async () => report);
    expect(await readAiCache("k6")).toEqual(report);
  });
});
