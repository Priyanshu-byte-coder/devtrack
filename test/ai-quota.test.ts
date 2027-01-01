import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRedisClient: vi.fn(),
  userRow: vi.fn(async (_githubId: string) => ({
    data: { created_at: "2020-01-01T00:00:00Z" } as {
      created_at: string;
    } | null,
    error: null as { message: string } | null,
  })),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (_column: string, githubId: string) => ({
          maybeSingle: () => mocks.userRow(githubId),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/metrics-cache", () => ({
  getRedisClient: mocks.getRedisClient,
}));

// The in-memory limiter is module state, so every test starts from a fresh import.
async function loadCheckAiQuota() {
  vi.resetModules();
  return (await import("@/lib/ai-quota")).checkAiQuota;
}

describe("checkAiQuota with Redis", () => {
  const redisEval = vi.fn();

  beforeEach(() => {
    redisEval.mockReset();
    mocks.getRedisClient.mockReturnValue({ eval: redisEval });
  });

  it("lets a request through when the script admits it", async () => {
    redisEval.mockResolvedValue([1, 0]);
    const checkAiQuota = await loadCheckAiQuota();

    expect(await checkAiQuota("42")).toBeNull();
  });

  it("charges the user and global buckets in one Redis round trip", async () => {
    redisEval.mockResolvedValue([1, 0]);
    const checkAiQuota = await loadCheckAiQuota();
    await checkAiQuota("42");

    expect(redisEval).toHaveBeenCalledTimes(1);
    const [script, keys, args] = redisEval.mock.calls[0];
    expect(keys).toEqual(["ai:user:42", "ai:global"]);
    expect(args).toEqual([3600, 10, 500]);
    // The script must test both buckets before it charges either one.
    expect(script.indexOf("return {0, retry}")).toBeGreaterThan(-1);
    expect(script.indexOf("return {0, retry}")).toBeLessThan(
      script.indexOf("INCR")
    );
  });

  it("passes multi-unit cost to the Redis script when cost > 1", async () => {
    redisEval.mockResolvedValue([1, 0]);
    const checkAiQuota = await loadCheckAiQuota();
    await checkAiQuota("42", 4);

    expect(redisEval).toHaveBeenCalledTimes(1);
    const [script, keys, args] = redisEval.mock.calls[0];
    expect(keys).toEqual(["ai:user:42", "ai:global"]);
    expect(args).toEqual([3600, 10, 500, 4]);
    expect(script).toContain("INCRBY");
  });

  it("answers 429 with the wait the script reports", async () => {
    redisEval.mockResolvedValue([0, 1234]);
    const checkAiQuota = await loadCheckAiQuota();
    const response = await checkAiQuota("42");

    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toBe("1234");
    expect(await response?.json()).toEqual({
      error: "AI usage limit reached. Please try again later.",
    });
  });

  it.each([
    [0, "1"],
    [-1, "1"],
  ])(
    "never advertises a wait shorter than a second (%s)",
    async (ttl, header) => {
      redisEval.mockResolvedValue([0, ttl]);
      const checkAiQuota = await loadCheckAiQuota();

      expect((await checkAiQuota("42"))?.headers.get("Retry-After")).toBe(
        header
      );
    }
  );

  it("refuses with a finite Retry-After when the reply carries no wait", async () => {
    redisEval.mockResolvedValue([]);
    const checkAiQuota = await loadCheckAiQuota();
    const response = await checkAiQuota("42");

    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toBe("3600");
  });

  it("fails closed when Redis throws", async () => {
    redisEval.mockRejectedValue(new Error("connection refused"));
    const checkAiQuota = await loadCheckAiQuota();
    const response = await checkAiQuota("42");

    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({
      error: "AI quota storage is unavailable",
    });
  });

  it("fails closed when the reply is not an array", async () => {
    redisEval.mockResolvedValue(null);
    const checkAiQuota = await loadCheckAiQuota();

    expect((await checkAiQuota("42"))?.status).toBe(503);
  });
});

describe("checkAiQuota without Redis", () => {
  const T0 = new Date("2026-12-04T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    mocks.getRedisClient.mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("refuses in production, where the quota must be shared across instances", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const checkAiQuota = await loadCheckAiQuota();
    const response = await checkAiQuota("42");

    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({
      error: "AI quota storage is unavailable",
    });
  });

  it("allows 10 requests per user per hour, then answers 429", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let i = 0; i < 10; i++) expect(await checkAiQuota("42")).toBeNull();

    const response = await checkAiQuota("42");
    expect(response?.status).toBe(429);
    expect(Number(response?.headers.get("Retry-After"))).toBe(3600);
  });

  it("counts the Retry-After down as the window ages", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let i = 0; i < 10; i++) await checkAiQuota("42");
    vi.advanceTimersByTime(600_000);

    expect((await checkAiQuota("42"))?.headers.get("Retry-After")).toBe("3000");
  });

  it("keeps users independent and refills after the window", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let i = 0; i < 10; i++) await checkAiQuota("42");

    expect(await checkAiQuota("43")).toBeNull();
    vi.advanceTimersByTime(3_600_001);
    expect(await checkAiQuota("42")).toBeNull();
  });

  it("shares a global budget of 500 requests per hour across users", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let u = 0; u < 50; u++)
      for (let i = 0; i < 10; i++)
        expect(await checkAiQuota(`user-${u}`)).toBeNull();

    expect((await checkAiQuota("user-50"))?.status).toBe(429);
  });

  it("does not charge the user for a request the global cap refused", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let u = 0; u < 50; u++)
      for (let i = 0; i < 10; i++) await checkAiQuota(`user-${u}`);

    // Half an hour later "x" retries ten times while the global budget is still
    // spent. Each one is refused for the global cap, with the global wait.
    vi.advanceTimersByTime(1_800_000);
    for (let i = 0; i < 10; i++) {
      const refused = await checkAiQuota("x");
      expect(refused?.status).toBe(429);
      expect(refused?.headers.get("Retry-After")).toBe("1800");
    }

    // The global window rolls over while x's own window is still open. x never
    // got an answer, so the whole personal allowance must still be there.
    vi.advanceTimersByTime(1_801_000);
    for (let i = 0; i < 10; i++) expect(await checkAiQuota("x")).toBeNull();
    expect((await checkAiQuota("x"))?.status).toBe(429);
  });

  it("does not charge the global budget for a request the user's own limit refused", async () => {
    const checkAiQuota = await loadCheckAiQuota();
    for (let i = 0; i < 10; i++) await checkAiQuota("noisy");
    for (let i = 0; i < 100; i++)
      expect((await checkAiQuota("noisy"))?.status).toBe(429);

    // 490 requests are left in the global budget, exactly 49 users' worth.
    for (let u = 0; u < 49; u++)
      for (let i = 0; i < 10; i++)
        expect(await checkAiQuota(`user-${u}`)).toBeNull();
    expect((await checkAiQuota("user-49"))?.status).toBe(429);
  });

  it("charges multi-unit cost accurately and refunds user bucket on global refusal", async () => {
    const checkAiQuota = await loadCheckAiQuota();

    // Two 4-call CV generations consume 8 of the user's 10-call allowance.
    expect(await checkAiQuota("cv-user", 4)).toBeNull();
    expect(await checkAiQuota("cv-user", 4)).toBeNull();
    expect((await checkAiQuota("cv-user", 4))?.status).toBe(429);
    // Two single calls still fit (8 + 2 = 10).
    expect(await checkAiQuota("cv-user")).toBeNull();
    expect(await checkAiQuota("cv-user")).toBeNull();
    expect((await checkAiQuota("cv-user"))?.status).toBe(429);

    // Fill the remaining global budget to 498 (currently 10 used, 490 left).
    for (let u = 0; u < 48; u++)
      for (let i = 0; i < 10; i++)
        expect(await checkAiQuota(`filler-${u}`)).toBeNull();
    for (let i = 0; i < 8; i++) expect(await checkAiQuota("tail")).toBeNull();

    // A 4-cost request exceeds the 2 remaining global slots -> refused & refunded.
    expect((await checkAiQuota("fresh-user", 4))?.status).toBe(429);
    expect(await checkAiQuota("fresh-user", 2)).toBeNull();
  });
});

async function loadQuota() {
  vi.resetModules();
  return import("@/lib/ai-quota");
}

describe("refundAiQuota with Redis", () => {
  const redisEval = vi.fn();

  beforeEach(() => {
    redisEval.mockReset();
    mocks.getRedisClient.mockReturnValue({ eval: redisEval });
  });

  it("gives the unit back to the user and global buckets in one round trip", async () => {
    redisEval.mockResolvedValue(1);
    const { refundAiQuota } = await loadQuota();
    await refundAiQuota("42");

    expect(redisEval).toHaveBeenCalledTimes(1);
    const [script, keys, args] = redisEval.mock.calls[0];
    expect(keys).toEqual(["ai:user:42", "ai:global"]);
    expect(args).toEqual([1]);
    // Never below zero, and DECRBY rather than SET so the window keeps its TTL.
    expect(script).toContain("if current > 0");
    expect(script).toContain("math.min(cost, current)");
    expect(script).toContain("DECRBY");
    expect(script).not.toContain("EXPIRE");
  });

  it("refunds a multi-unit charge", async () => {
    redisEval.mockResolvedValue(1);
    const { refundAiQuota } = await loadQuota();
    await refundAiQuota("42", 4);

    expect(redisEval.mock.calls[0][2]).toEqual([4]);
  });

  it("does not throw when Redis is unreachable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    redisEval.mockRejectedValue(new Error("connection refused"));
    const { refundAiQuota } = await loadQuota();

    await expect(refundAiQuota("42")).resolves.toBeUndefined();
  });
});

describe("refundAiQuota without Redis", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T00:00:00Z"));
    mocks.getRedisClient.mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lets the user make the request again after a refund", async () => {
    const { checkAiQuota, refundAiQuota } = await loadQuota();
    for (let i = 0; i < 10; i++) await checkAiQuota("42");
    expect((await checkAiQuota("42"))?.status).toBe(429);

    await refundAiQuota("42");
    expect(await checkAiQuota("42")).toBeNull();
    expect((await checkAiQuota("42"))?.status).toBe(429);
  });

  it("gives the unit back to the global budget too", async () => {
    const { checkAiQuota, refundAiQuota } = await loadQuota();
    for (let u = 0; u < 50; u++)
      for (let i = 0; i < 10; i++) await checkAiQuota(`user-${u}`);
    expect((await checkAiQuota("late"))?.status).toBe(429);

    await refundAiQuota("user-0");
    expect(await checkAiQuota("late")).toBeNull();
  });

  it("never pushes a bucket below zero", async () => {
    const { checkAiQuota, refundAiQuota } = await loadQuota();
    await refundAiQuota("42");
    await refundAiQuota("42");

    // Refunds with nothing charged must not add extra allowance.
    for (let i = 0; i < 10; i++) expect(await checkAiQuota("42")).toBeNull();
    expect((await checkAiQuota("42"))?.status).toBe(429);
  });
});

describe("AI quota pools by account age", () => {
  const redis = { eval: vi.fn(), get: vi.fn(), set: vi.fn() };
  const fresh = () => ({
    data: { created_at: new Date().toISOString() },
    error: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    redis.eval.mockResolvedValue([1, 0]);
    redis.get.mockResolvedValue(null);
    mocks.getRedisClient.mockReturnValue(redis);
  });

  it("charges and refunds a new account in the small pool", async () => {
    mocks.userRow.mockResolvedValueOnce(fresh()).mockResolvedValueOnce(fresh());
    const { checkAiQuota, refundAiQuota } = await loadQuota();
    await checkAiQuota("new");
    await refundAiQuota("new");

    expect(redis.eval.mock.calls[0][1]).toEqual([
      "ai:user:new",
      "ai:global:new",
    ]);
    expect(redis.eval.mock.calls[0][2]).toEqual([3600, 10, 100]);
    expect(redis.eval.mock.calls[1][1]).toEqual([
      "ai:user:new",
      "ai:global:new",
    ]);
  });

  it("uses the cached creation date without querying", async () => {
    redis.get.mockResolvedValue("2020-01-01T00:00:00Z");
    const { checkAiQuota } = await loadQuota();
    await checkAiQuota("old");

    expect(mocks.userRow).not.toHaveBeenCalled();
    expect(redis.eval.mock.calls[0][1]).toEqual(["ai:user:old", "ai:global"]);
  });

  it("caches the creation date for a day", async () => {
    const { checkAiQuota } = await loadQuota();
    await checkAiQuota("old");

    expect(redis.set).toHaveBeenCalledWith(
      "ai:created:old",
      "2020-01-01T00:00:00Z",
      { ex: 86400 }
    );
  });

  it("keeps the main pool when the lookup fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.userRow.mockResolvedValueOnce({
      data: null,
      error: { message: "down" },
    });
    const { checkAiQuota } = await loadQuota();
    await checkAiQuota("42");

    expect(redis.eval.mock.calls[0][1]).toEqual(["ai:user:42", "ai:global"]);
  });

  it("new accounts cannot use up the pool of established ones", async () => {
    mocks.getRedisClient.mockReturnValue(null);
    mocks.userRow.mockImplementation(async (githubId) =>
      githubId.startsWith("new")
        ? fresh()
        : { data: { created_at: "2020-01-01T00:00:00Z" }, error: null }
    );
    const { checkAiQuota } = await loadQuota();
    for (let u = 0; u < 10; u++)
      for (let i = 0; i < 10; i++) await checkAiQuota(`new-${u}`);

    expect((await checkAiQuota("new-last"))?.status).toBe(429);
    expect(await checkAiQuota("veteran")).toBeNull();
  });
});
