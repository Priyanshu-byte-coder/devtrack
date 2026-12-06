import { beforeEach, describe, expect, it, vi } from "vitest";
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
    mocks.cacheGet.mockResolvedValue(null);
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

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub API error" });
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });
});

describe("GET /api/metrics/compare caching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      accessToken: "token",
      githubLogin: "viewer",
      githubId: "1",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(false);
    mocks.metricsCacheKey.mockReturnValue("compare-cache-key");
    mocks.cacheGet.mockResolvedValue(null);
  });

  function mockSuccessfulGitHub() {
    const responses = [
      githubResponse(200, { login: "octocat" }),
      githubResponse(200, { items: [] }),
      githubResponse(200, [{ language: "TypeScript", fork: false }]),
      githubResponse(200, { total_count: 12 }),
    ];
    mocks.githubRequest.mockImplementation(async () => {
      const response = responses.shift();
      if (!response) throw new Error("Unexpected GitHub request");
      return response;
    });
  }

  it("returns cached payload with fromCache: true on cache hit", async () => {
    const cachedPayload = {
      username: "octocat",
      streak: 5,
      commits30d: 14,
      topLanguage: "TypeScript",
      prs: 12,
      weeklyCommits: [],
    };
    mocks.cacheGet.mockResolvedValue(cachedPayload);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...cachedPayload,
      fromCache: true,
    });
    expect(mocks.cacheGet).toHaveBeenCalledWith("compare-cache-key", 300);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it("fetches from GitHub and populates cache on cache miss", async () => {
    mockSuccessfulGitHub();

    const response = await GET(request());

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.username).toBe("octocat");
    expect(body.topLanguage).toBe("TypeScript");
    expect(body.prs).toBe(12);
    expect(body.fromCache).toBe(false);
    expect(mocks.cacheGet).toHaveBeenCalledWith("compare-cache-key", 300);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(4);
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "compare-cache-key",
      expect.objectContaining({
        username: "octocat",
        topLanguage: "TypeScript",
        prs: 12,
      }),
      300
    );
  });

  it("skips cacheGet and still returns 200 when cache is bypassed", async () => {
    mocks.isMetricsCacheBypassed.mockReturnValue(true);
    mockSuccessfulGitHub();

    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/compare?username=octocat&refresh=true"
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.username).toBe("octocat");
    expect(body.fromCache).toBe(false);
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.githubRequest).toHaveBeenCalledTimes(4);
    expect(mocks.cacheSet).toHaveBeenCalledOnce();
  });
});
