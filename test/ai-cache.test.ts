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
  it("checks quota only once for concurrent identical requests", async () => {
    let release!: (value: string) => void;

    const allowCall = vi.fn(async () => true);

    const generate = vi.fn(
      () => new Promise<string>((resolve) => (release = resolve))
    );

    const a = getOrGenerate({
      key: "concurrent-quota",
      generate,
      allowCall,
    });

    const b = getOrGenerate({
      key: "concurrent-quota",
      generate,
      allowCall,
    });

    await vi.waitFor(() => {
      expect(generate).toHaveBeenCalledTimes(1);
    });

    release("answer");

    const [resultA, resultB] = await Promise.all([a, b]);

    expect(resultA.value).toBe("answer");
    expect(resultB.value).toBe("answer");
    expect(allowCall).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("shares quota refusal between concurrent identical requests", async () => {
    let release!: (allowed: boolean) => void;

    const allowCall = vi.fn(
      () => new Promise<boolean>((resolve) => (release = resolve))
    );

    const generate = vi.fn(async () => "answer");

    const a = getOrGenerate({
      key: "concurrent-refusal",
      generate,
      allowCall,
    });

    const b = getOrGenerate({
      key: "concurrent-refusal",
      generate,
      allowCall,
    });

    await vi.waitFor(() => {
      expect(allowCall).toHaveBeenCalledTimes(1);
    });

    release(false);

    const [resultA, resultB] = await Promise.all([a, b]);

    expect(resultA).toEqual({
      value: null,
      cached: false,
      refused: true,
    });

    expect(resultB).toEqual({
      value: null,
      cached: false,
      refused: true,
    });

    expect(allowCall).toHaveBeenCalledTimes(1);
    expect(generate).not.toHaveBeenCalled();
  });
  it("isolates quota admission by user while sharing identical generation", async () => {
    let release!: (value: string) => void;

    const allowUserA = vi.fn(async () => true);
    const allowUserB = vi.fn(async () => true);

    const generate = vi.fn(
      () => new Promise<string>((resolve) => (release = resolve))
    );

    const a = getOrGenerate({
      key: "shared-repo-request",
      admissionKey: "user-a",
      generate,
      allowCall: allowUserA,
    });

    const b = getOrGenerate({
      key: "shared-repo-request",
      admissionKey: "user-b",
      generate,
      allowCall: allowUserB,
    });

    await vi.waitFor(() => {
      expect(allowUserA).toHaveBeenCalledTimes(1);
      expect(allowUserB).toHaveBeenCalledTimes(1);
      expect(generate).toHaveBeenCalledTimes(1);
    });

    release("shared answer");

    const [resultA, resultB] = await Promise.all([a, b]);

    expect(resultA.value).toBe("shared answer");
    expect(resultB.value).toBe("shared answer");
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("does not share quota refusal between different users", async () => {
    let release!: (value: string) => void;

    const refusal = Response.json(
      { error: "AI usage limit reached" },
      { status: 429 }
    );

    const allowUserA = vi.fn(async () => true);
    const allowUserB = vi.fn(async () => refusal);

    const generate = vi.fn(
      () => new Promise<string>((resolve) => (release = resolve))
    );

    const a = getOrGenerate({
      key: "shared-refusal-request",
      admissionKey: "user-a",
      generate,
      allowCall: allowUserA,
    });

    const b = getOrGenerate({
      key: "shared-refusal-request",
      admissionKey: "user-b",
      generate,
      allowCall: allowUserB,
    });

    const resultB = await b;

    expect(resultB.refused).toBe(true);
    expect(resultB.refusal).toBe(refusal);
    expect(generate).toHaveBeenCalledTimes(1);

    await vi.waitFor(() => {
      expect(generate).toHaveBeenCalledTimes(1);
    });

    release("answer");

    const resultA = await a;

    expect(resultA.value).toBe("answer");
    expect(resultA.refused).toBe(false);
  });

  it("returns a newly cached answer even if a concurrent user's quota check is refused", async () => {
    let releaseGeneration!: (value: string) => void;
    let refuseUserB!: (allowed: boolean) => void;

    const generate = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseGeneration = resolve;
        })
    );

    const allowUserA = vi.fn(async () => true);

    const allowUserB = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          refuseUserB = resolve;
        })
    );

    // User A starts generating the answer.
    const requestA = getOrGenerate({
      key: "shared-race-request",
      admissionKey: "user-a",
      generate,
      allowCall: allowUserA,
    });

    await vi.waitFor(() => {
      expect(generate).toHaveBeenCalledTimes(1);
    });

    // User B starts while A is still generating.
    const requestB = getOrGenerate({
      key: "shared-race-request",
      admissionKey: "user-b",
      generate,
      allowCall: allowUserB,
    });

    // Ensure B has missed the initial cache lookup and is checking quota.
    await vi.waitFor(() => {
      expect(allowUserB).toHaveBeenCalledTimes(1);
    });

    // A finishes and populates the cache.
    releaseGeneration("shared answer");

    const resultA = await requestA;
    expect(resultA.value).toBe("shared answer");

    // B's quota check now refuses, but the answer is already cached.
    refuseUserB(false);

    const resultB = await requestB;

    expect(resultB.value).toBe("shared answer");
    expect(resultB.cached).toBe(true);
    expect(resultB.refused).toBe(false);

    // No second provider generation.
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
