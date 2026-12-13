import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/leaderboard/rebuild/route";

const mocks = vi.hoisted(() => ({
  buildLeaderboard: vi.fn(),
  cacheSet: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
  revalidateTag: vi.fn(),
  setMemoryCachedLeaderboard: vi.fn(),
  supabaseUpsert: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
}));

vi.mock("@/lib/leaderboard", () => ({
  buildLeaderboard: mocks.buildLeaderboard,
  getLeaderboardCacheKey: (period = "month") => `leaderboard:v1:${period}`,
  LEADERBOARD_PERIODS: ["all", "month", "week"],
  setMemoryCachedLeaderboard: mocks.setMemoryCachedLeaderboard,
  LEADERBOARD_KEEP_SECONDS: 172800,
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheSet: mocks.cacheSet,
  invalidateLeaderboardCache: mocks.invalidateLeaderboardCache,
}));

vi.mock("@/lib/database-json", () => ({
  toDatabaseJson: (val: unknown) => val,
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function createRequest(options?: {
  token?: string | null;
  headers?: Record<string, string>;
  body?: unknown;
}): NextRequest {
  const headers = new Headers(options?.headers);
  if (options?.token !== undefined) {
    if (options.token !== null) {
      headers.set("x-devtrack-rebuild-token", options.token);
    }
  }
  return new NextRequest("http://localhost/api/leaderboard/rebuild", {
    method: "POST",
    headers,
    ...(options?.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
}

describe("POST /api/leaderboard/rebuild", () => {
  const originalEnv = process.env;
  const TEST_SECRET = "super-secret-rebuild-token-12345";
  const mockPayload = {
    generatedAt: "2026-11-29T00:00:00.000Z",
    entries: [
      { rank: 1, login: "alice", score: 100 },
      { rank: 2, login: "bob", score: 90 },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      LEADERBOARD_REBUILD_TOKEN: TEST_SECRET,
    };

    mocks.supabaseFrom.mockReturnValue({
      upsert: mocks.supabaseUpsert,
    });
    mocks.supabaseUpsert.mockResolvedValue({ data: null, error: null });
    mocks.buildLeaderboard.mockResolvedValue(mockPayload);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.invalidateLeaderboardCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("Authentication / Secret validation", () => {
    it("rejects with 401 when the rebuild token header is missing", async () => {
      const req = createRequest();
      const res = await POST(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.buildLeaderboard).not.toHaveBeenCalled();
      expect(mocks.cacheSet).not.toHaveBeenCalled();
      expect(mocks.setMemoryCachedLeaderboard).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("rejects with 401 when the token header has an invalid value", async () => {
      const req = createRequest({ token: "wrong-secret-token" });
      const res = await POST(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.buildLeaderboard).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("rejects with 401 when LEADERBOARD_REBUILD_TOKEN environment variable is not configured", async () => {
      delete process.env.LEADERBOARD_REBUILD_TOKEN;

      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.buildLeaderboard).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });
  });

  describe("Successful rebuild flow", () => {
    it("rebuilds all periods, updates period keys in memory/redis/Supabase, and revalidates tag", async () => {
      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        ok: true,
        generatedAt: "2026-11-29T00:00:00.000Z",
      });

      expect(mocks.buildLeaderboard).toHaveBeenCalledTimes(3);
      expect(mocks.buildLeaderboard).toHaveBeenCalledWith({ period: "all" });
      expect(mocks.buildLeaderboard).toHaveBeenCalledWith({ period: "month" });
      expect(mocks.buildLeaderboard).toHaveBeenCalledWith({ period: "week" });

      for (const period of ["all", "month", "week"]) {
        const expectedKey = `leaderboard:v1:${period}`;
        expect(mocks.invalidateLeaderboardCache).toHaveBeenCalledWith(period);
        expect(mocks.cacheSet).toHaveBeenCalledWith(
          expectedKey,
          mockPayload,
          // Kept two days like every other writer, so a missed refresh
          // still leaves a board to serve.
          172800
        );
        expect(mocks.setMemoryCachedLeaderboard).toHaveBeenCalledWith(
          mockPayload,
          period
        );
        expect(mocks.supabaseUpsert).toHaveBeenCalledWith(
          expect.objectContaining({
            key: expectedKey,
            payload: mockPayload,
            building_until: null,
          }),
          { onConflict: "key" }
        );
      }

      expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard", {
        expire: 0,
      });
    });
  });

  describe("Error handling and resiliency", () => {
    it("logs warning and still succeeds with 200 when Supabase cache persistence throws an error", async () => {
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      mocks.supabaseUpsert.mockRejectedValue(
        new Error("Database connection timeout")
      );

      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        ok: true,
        generatedAt: "2026-11-29T00:00:00.000Z",
      });

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[Leaderboard] Failed to persist cache to Supabase during rebuild:",
        expect.any(Error)
      );

      consoleWarnSpy.mockRestore();
    });

    it("logs warning and still succeeds with 200 when Supabase upsert resolves with { error }", async () => {
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      mocks.supabaseUpsert.mockImplementation(() => {
        throw new Error("Supabase upsert returned error");
      });

      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        ok: true,
        generatedAt: "2026-11-29T00:00:00.000Z",
      });

      consoleWarnSpy.mockRestore();
    });

    it("returns 500 when buildLeaderboard throws an unexpected error", async () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.buildLeaderboard.mockRejectedValue(
        new Error("GitHub API quota exceeded")
      );

      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Rebuild failed" });

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "[Leaderboard] Rebuild failed:",
        expect.any(Error)
      );

      expect(mocks.cacheSet).not.toHaveBeenCalled();
      expect(mocks.setMemoryCachedLeaderboard).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });

    it("returns 500 when cacheSet throws an unexpected error", async () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.cacheSet.mockRejectedValue(new Error("Redis connection refused"));

      const req = createRequest({ token: TEST_SECRET });
      const res = await POST(req);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Rebuild failed" });

      expect(mocks.setMemoryCachedLeaderboard).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });
});
