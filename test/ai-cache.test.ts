import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiCacheKey,
  generateAndCache,
  getOrGenerate,
  readAiCache,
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

    expect(first).toEqual({ value: "answer", cached: false });
    expect(second).toEqual({ value: "answer", cached: true });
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

    expect(refreshed).toEqual({ value: "new", cached: false });
    expect(after).toEqual({ value: "new", cached: true });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("generateAndCache stores structured values as they are", async () => {
    const report = { archetype: "Night Owl", strengths: ["focus"] };
    await generateAndCache("k6", async () => report);
    expect(await readAiCache("k6")).toEqual(report);
  });
});
