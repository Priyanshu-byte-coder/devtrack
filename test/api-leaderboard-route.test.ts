import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  getLeaderboardData: vi.fn(),
  filterLeaderboardByLanguage: vi.fn(),
  getUpstashConfig: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
  upstashTryAcquireLock: vi.fn(),
  upstashReleaseLock: vi.fn(),
  filterLeaderboardByPlace: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  isMetricsCacheBypassed: () => false,
}));

vi.mock("@/lib/leaderboard", () => ({
  CACHE_STALE_SECONDS: 21600,
  LEADERBOARD_BUILD_LOCK_KEY: "leaderboard:build-lock:v1",
  getLeaderboardCacheKey: (period = "month") => `leaderboard:v1:${period}`,
  readSavedBoard: mocks.cacheGet,
  getLeaderboardData: mocks.getLeaderboardData,
  filterLeaderboardByLanguage: mocks.filterLeaderboardByLanguage,
  isFresh: () => false,
}));

vi.mock("@/lib/leaderboard-places", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leaderboard-places")>()),
  filterLeaderboardByPlace: mocks.filterLeaderboardByPlace,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
  upstashTryAcquireLock: mocks.upstashTryAcquireLock,
  upstashReleaseLock: mocks.upstashReleaseLock,
}));

import { GET } from "@/app/api/leaderboard/route";

const boardPayload = {
  generatedAt: "2026-12-04T00:00:00.000Z",
  refreshSeconds: 10800,
  leaders: { streak: [], commits: [], prs: [] },
};

describe("GET /api/leaderboard distributed build lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cacheGet.mockResolvedValue(null);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.test",
      token: "token",
    });
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({ allowed: true });
    mocks.upstashTryAcquireLock.mockResolvedValue(true);
    mocks.upstashReleaseLock.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("releases the build lock with its owner token after a successful build", async () => {
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=all")
    );

    expect(res.status).toBe(200);
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "leaderboard:build-lock:v1:leaderboard:v1:all",
        ttlSeconds: 300,
        value: expect.any(String),
      })
    );
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:all",
      value: lockToken,
    });
  });

  it("leaves saving the base board to the builder, which keeps it for two days", async () => {
    // Rewriting it here with a 6-hour TTL meant one missed refresh left no
    // board, and the next visitor had to build one (2026-12-12 outage).
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=week")
    );

    expect(res.status).toBe(200);
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it("saves a language board under its own key", async () => {
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);
    mocks.filterLeaderboardByLanguage.mockResolvedValue(boardPayload);

    const res = await GET(
      new NextRequest(
        "http://localhost/api/leaderboard?period=week&lang=typescript"
      )
    );

    expect(res.status).toBe(200);
    expect(mocks.cacheSet).toHaveBeenCalledExactlyOnceWith(
      "leaderboard:v1:week:public:typescript",
      boardPayload,
      21600
    );
  });

  it("releases the build lock when getLeaderboardData returns null", async () => {
    mocks.getLeaderboardData.mockResolvedValue(null);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=month")
    );

    expect(res.status).toBe(500);
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:month",
      value: lockToken,
    });
  });

  it("releases the build lock when getLeaderboardData throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getLeaderboardData.mockRejectedValue(new Error("boom"));

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=week")
    );

    expect(res.status).toBe(500);
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:week",
      value: lockToken,
    });
    errSpy.mockRestore();
  });

  it("returns 503 and does not release another worker's lock when lock acquisition fails", async () => {
    mocks.upstashTryAcquireLock.mockResolvedValue(false);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=all")
    );

    expect(res.status).toBe(503);
    expect(mocks.cacheGet).toHaveBeenCalledWith("leaderboard:v1:all");
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "leaderboard:build-lock:v1:leaderboard:v1:all",
      })
    );
    expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
  });

  it("serves the board without a lock when Redis doesn't answer", async () => {
    // Over its request quota, Upstash answers every command with an error:
    // no saved board and no lock. That used to be a 503 on every request.
    mocks.upstashTryAcquireLock.mockResolvedValue(null);
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=all")
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(boardPayload);
    expect(mocks.getLeaderboardData).toHaveBeenCalledWith(false, {
      period: "all",
    });
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
  });

  it("narrows the board to a state, without saving it", async () => {
    const narrowed = { ...boardPayload, generatedAt: "narrowed" };
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);
    mocks.filterLeaderboardByPlace.mockResolvedValue(narrowed);

    const res = await GET(
      new NextRequest(
        "http://localhost/api/leaderboard?country=in&region=gujarat"
      )
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(narrowed);
    expect(mocks.filterLeaderboardByPlace).toHaveBeenCalledWith(boardPayload, {
      country: "IN",
      region: "Gujarat",
    });
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.upstashTryAcquireLock).not.toHaveBeenCalled();
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it("serves concurrent place-filtered requests with 200 without acquiring a place-key lock", async () => {
    const narrowed = { ...boardPayload, generatedAt: "narrowed" };
    let releaseFilter!: () => void;
    const filterGate = new Promise<void>((resolve) => {
      releaseFilter = resolve;
    });

    mocks.upstashTryAcquireLock.mockResolvedValue(false);
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);
    mocks.filterLeaderboardByPlace.mockImplementation(async () => {
      await filterGate;
      return narrowed;
    });

    const req1 = GET(
      new NextRequest(
        "http://localhost/api/leaderboard?country=in&region=gujarat"
      )
    );
    const req2 = GET(
      new NextRequest(
        "http://localhost/api/leaderboard?country=in&region=gujarat"
      )
    );

    releaseFilter();
    const [res1, res2] = await Promise.all([req1, req2]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(await res1.json()).toEqual(narrowed);
    expect(await res2.json()).toEqual(narrowed);
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.upstashTryAcquireLock).not.toHaveBeenCalled();
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it.each([
    "country=XX",
    "region=Gujarat",
    "country=IN&region=Atlantis",
    "city=Pune",
    `college=${"x".repeat(130)}`,
  ])("rejects a bad place: %s", async (query) => {
    const res = await GET(
      new NextRequest(`http://localhost/api/leaderboard?${query}`)
    );
    expect(res.status).toBe(400);
    expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
  });
});

describe("GET /api/leaderboard payload", () => {
  it("does not expose players' internal ids", async () => {
    vi.clearAllMocks();
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.cacheGet.mockResolvedValue(null);
    const entry = { id: "user-uuid", username: "alice" };
    mocks.getLeaderboardData.mockResolvedValue({
      ...boardPayload,
      leaders: { streak: [entry], commits: [entry], prs: [entry] },
    });

    const res = await GET(new NextRequest("http://localhost/api/leaderboard"));
    const body = await res.json();

    expect(body.leaders.commits).toEqual([{ username: "alice" }]);
    expect(JSON.stringify(body)).not.toContain("user-uuid");
  });
});
