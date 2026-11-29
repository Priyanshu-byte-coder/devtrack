import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/leaderboard/refresh/route";

const mocks = vi.hoisted(() => ({
  refreshLeaderboardCache: vi.fn(),
}));

vi.mock("@/lib/leaderboard", () => ({
  refreshLeaderboardCache: mocks.refreshLeaderboardCache,
}));

function createRequest(options?: {
  authHeader?: string | null;
  headers?: Record<string, string>;
}): NextRequest {
  const headers = new Headers(options?.headers);
  if (options?.authHeader !== undefined) {
    if (options.authHeader !== null) {
      headers.set("authorization", options.authHeader);
    }
  }
  return new NextRequest("http://localhost/api/leaderboard/refresh", {
    method: "GET",
    headers,
  });
}

describe("GET /api/leaderboard/refresh", () => {
  const originalEnv = process.env;
  const TEST_CRON_SECRET = "test-cron-secret-12345";
  const mockPayload = {
    generatedAt: "2026-11-29T03:00:00.000Z",
    entries: [
      { rank: 1, login: "alice", score: 100 },
      { rank: 2, login: "bob", score: 90 },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    process.env = {
      ...originalEnv,
      CRON_SECRET: TEST_CRON_SECRET,
    };
    vi.stubEnv("NODE_ENV", "production");
    mocks.refreshLeaderboardCache.mockResolvedValue(mockPayload);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = originalEnv;
  });

  describe("Authentication / Secret validation", () => {
    it("returns 500 when CRON_SECRET is not configured", async () => {
      delete process.env.CRON_SECRET;

      const req = createRequest({ authHeader: `Bearer ${TEST_CRON_SECRET}` });
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "CRON_SECRET is not configured" });
      expect(mocks.refreshLeaderboardCache).not.toHaveBeenCalled();
    });

    it("rejects with 401 when authorization header is missing in production", async () => {
      const req = createRequest();
      const res = await GET(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.refreshLeaderboardCache).not.toHaveBeenCalled();
    });

    it("rejects with 401 when authorization header is invalid or has wrong secret", async () => {
      const req = createRequest({ authHeader: "Bearer wrong-secret" });
      const res = await GET(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.refreshLeaderboardCache).not.toHaveBeenCalled();
    });

    it("rejects with 401 when authorization header does not have Bearer prefix", async () => {
      const req = createRequest({ authHeader: TEST_CRON_SECRET });
      const res = await GET(req);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.refreshLeaderboardCache).not.toHaveBeenCalled();
    });

    it("allows bypassing authorization check when NODE_ENV is development even without valid auth header", async () => {
      vi.stubEnv("NODE_ENV", "development");

      const req = createRequest({ authHeader: "Bearer wrong-secret" });
      const res = await GET(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        success: true,
        generatedAt: mockPayload.generatedAt,
      });
      expect(mocks.refreshLeaderboardCache).toHaveBeenCalledTimes(1);
    });
  });

  describe("Successful refresh flow", () => {
    it("successfully refreshes leaderboard cache and returns success status with generatedAt", async () => {
      const req = createRequest({ authHeader: `Bearer ${TEST_CRON_SECRET}` });
      const res = await GET(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        success: true,
        generatedAt: "2026-11-29T03:00:00.000Z",
      });
      expect(mocks.refreshLeaderboardCache).toHaveBeenCalledTimes(1);
    });
  });

  describe("Error handling", () => {
    it("returns 500 when refreshLeaderboardCache throws an unexpected error", async () => {
      mocks.refreshLeaderboardCache.mockRejectedValue(
        new Error("Database query failed")
      );

      const req = createRequest({ authHeader: `Bearer ${TEST_CRON_SECRET}` });
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to refresh leaderboard cache" });
      expect(mocks.refreshLeaderboardCache).toHaveBeenCalledTimes(1);
    });

    it("returns 500 when refreshLeaderboardCache throws a non-Error exception", async () => {
      mocks.refreshLeaderboardCache.mockRejectedValue("Unknown string error");

      const req = createRequest({ authHeader: `Bearer ${TEST_CRON_SECRET}` });
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to refresh leaderboard cache" });
      expect(mocks.refreshLeaderboardCache).toHaveBeenCalledTimes(1);
    });
  });
});
