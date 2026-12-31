import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  isMetricsCacheBypassed: vi.fn(),
  metricsCacheKey: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  isMetricsCacheBypassed: mocks.isMetricsCacheBypassed,
  metricsCacheKey: mocks.metricsCacheKey,
  METRICS_CACHE_TTL_SECONDS: { compare: 300 },
}));

import { GET } from "@/app/api/metrics/compare/route";

function githubResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

function request() {
  return new NextRequest(
    "http://localhost/api/metrics/compare?username=octocat"
  );
}

describe("GET /api/metrics/compare upstream failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      accessToken: "token",
      githubLogin: "viewer",
      githubId: "1",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(false);
    mocks.metricsCacheKey.mockReturnValue("compare-cache-key");
  });

  it.each([
    { failedRequest: "commit search", failedIndex: 1 },
    { failedRequest: "repository lookup", failedIndex: 2 },
    { failedRequest: "pull request search", failedIndex: 3 },
  ])("returns 502 when the $failedRequest fails", async ({ failedIndex }) => {
    const responses = [
      githubResponse(200, { login: "octocat" }),
      githubResponse(200, { items: [] }),
      githubResponse(200, []),
      githubResponse(200, { total_count: 0 }),
    ];
    responses[failedIndex] = githubResponse(503, { message: "unavailable" });
    mocks.githubRequest.mockImplementation(async () => {
      const response = responses.shift();
      if (!response) throw new Error("Unexpected GitHub request");
      return response;
    });

    const response = await GET(request());
    if (!response) throw new Error("Compare route did not return a response");

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub API error" });
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });
});

describe("GET /api/metrics/compare commit dates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T05:00:00Z"));
    mocks.getServerSession.mockResolvedValue({
      accessToken: "token",
      githubLogin: "viewer",
      githubId: "1",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(false);
    mocks.cacheGet.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("dates commits in UTC, like the streak's today", async () => {
    // GitHub's commit search keeps the author's offset: this is 2026-06-16
    // (yesterday) in UTC, though the local date is 2026-06-15.
    const commit = {
      commit: { author: { date: "2026-06-15T20:00:00-08:00" } },
    };
    const responses = [
      githubResponse(200, { login: "octocat" }),
      githubResponse(200, { items: [commit] }),
      githubResponse(200, []),
      githubResponse(200, { total_count: 0 }),
    ];
    mocks.githubRequest.mockImplementation(async () => responses.shift());

    const response = await GET(request());
    const body = await response?.json();

    expect(body.streak).toBe(1);
  });
});

describe("GET /api/metrics/compare commit search pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T05:00:00Z"));
    mocks.getServerSession.mockResolvedValue({
      accessToken: "token",
      githubLogin: "viewer",
      githubId: "1",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(true);
    mocks.metricsCacheKey.mockReturnValue("compare-cache-key");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts commits past the first page of the 90-day search", async () => {
    // 150 commits, all inside the last 30 days: GitHub returns them one
    // 100-item page at a time.
    const page1 = Array.from({ length: 100 }, () => ({
      commit: { author: { date: "2026-06-16T10:00:00Z" } },
    }));
    const page2 = Array.from({ length: 50 }, () => ({
      commit: { author: { date: "2026-06-15T10:00:00Z" } },
    }));

    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/search/commits")) {
        const page = Number(new URL(url).searchParams.get("page") ?? "1");
        return githubResponse(200, {
          total_count: 150,
          items: page === 1 ? page1 : page === 2 ? page2 : [],
        });
      }
      if (url.includes("/search/issues"))
        return githubResponse(200, { total_count: 0 });
      if (url.includes("/repos")) return githubResponse(200, []);
      return githubResponse(200, { login: "octocat" });
    });

    const response = await GET(request());
    if (!response) throw new Error("Compare route did not return a response");
    const body = await response.json();

    expect(body.commits30d).toBe(150);
  });
});
