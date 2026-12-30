import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  return import("@/lib/upstash-rest");
}

function reply(body: unknown) {
  return { ok: true, json: async () => body } as Response;
}

describe("upstashRateLimitRefund", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("decrements the key with a script that never goes below zero", async () => {
    fetchMock.mockResolvedValue(reply([{ result: 2 }]));
    const { upstashRateLimitRefund } = await load();
    await upstashRateLimitRefund({ key: "ai-insights:u1", windowSeconds: 60 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [command] = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(command[0]).toBe("EVAL");
    expect(command[2]).toBe(1);
    expect(command[3]).toBe("ai-insights:u1");
    // DECR keeps the TTL; the guard stops a refund with nothing charged.
    expect(command[1]).toContain("if c > 0 then");
    expect(command[1]).toContain("DECR");
    expect(command[1]).not.toContain("EXPIRE");
  });

  it("refunds the in-memory fallback when Redis can't be reached", async () => {
    // Both charges land in the fallback because Redis is down.
    fetchMock.mockRejectedValue(new Error("network down"));
    const { upstashRateLimitFixedWindow, upstashRateLimitRefund } =
      await load();
    const options = { key: "ai-insights:u2", limit: 2, windowSeconds: 60 };
    expect((await upstashRateLimitFixedWindow(options)).allowed).toBe(true);
    expect((await upstashRateLimitFixedWindow(options)).allowed).toBe(true);
    expect((await upstashRateLimitFixedWindow(options)).allowed).toBe(false);

    await upstashRateLimitRefund({ key: options.key, windowSeconds: 60 });
    expect((await upstashRateLimitFixedWindow(options)).allowed).toBe(true);
    expect((await upstashRateLimitFixedWindow(options)).allowed).toBe(false);
  });

  it("does not throw when there is nothing to refund", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const { upstashRateLimitRefund } = await load();

    await expect(
      upstashRateLimitRefund({ key: "never-charged", windowSeconds: 60 })
    ).resolves.toBeUndefined();
  });
});
