import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/compare/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { cacheDelete, metricsCacheKey } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

function request(url: string) {
  return new NextRequest(url);
}

function mockGitHubCompareSuccess(prCount = 7, language = "TypeScript") {
  mocks.githubRequest.mockImplementation(async (url: string) => {
    if (url.includes("/search/commits")) {
      return new Response(
        JSON.stringify({
          items: [{ commit: { author: { date: new Date().toISOString() } } }],
        }),
        { status: 200 }
      );
    }

    if (url.includes("/repos?")) {
      return new Response(JSON.stringify([{ language, fork: false }]), {
        status: 200,
      });
    }

    if (url.includes("/search/issues")) {
      return new Response(JSON.stringify({ total_count: prCount }), {
        status: 200,
      });
    }

    return new Response(JSON.stringify({ login: "octocat" }), { status: 200 });
  });
}

describe("GET /api/metrics/compare", () => {
  const viewerId = "gh-viewer-1";
  const target = "octocat";

  beforeEach(async () => {
    vi.clearAllMocks();
    await cacheDelete(metricsCacheKey(viewerId, "compare", { target }));
    mocks.getServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "viewer",
      githubId: viewerId,
    });
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await GET(
      request("http://localhost/api/metrics/compare?username=octocat")
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 400 for missing or invalid username", async () => {
    const missing = await GET(request("http://localhost/api/metrics/compare"));
    expect(missing.status).toBe(400);

    const invalid = await GET(
      request("http://localhost/api/metrics/compare?username=-bad-")
    );
    expect(invalid.status).toBe(400);
  });

  it("caches compare payload and serves subsequent reads from cache", async () => {
    mockGitHubCompareSuccess(5, "TypeScript");

    const first = await GET(
      request("http://localhost/api/metrics/compare?username=octocat")
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody).toMatchObject({
      username: "octocat",
      prs: 5,
      topLanguage: "TypeScript",
      fromCache: false,
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(4);

    mocks.githubRequest.mockClear();

    const second = await GET(
      request("http://localhost/api/metrics/compare?username=octocat")
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody).toMatchObject({
      username: "octocat",
      prs: 5,
      topLanguage: "TypeScript",
      fromCache: true,
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("fetches fresh data and updates cache when refresh=true bypasses cache", async () => {
    mockGitHubCompareSuccess(5, "TypeScript");
    await GET(request("http://localhost/api/metrics/compare?username=octocat"));

    mockGitHubCompareSuccess(12, "Rust");

    const refreshed = await GET(
      request(
        "http://localhost/api/metrics/compare?username=octocat&refresh=true"
      )
    );
    expect(refreshed.status).toBe(200);
    const refreshedBody = await refreshed.json();
    expect(refreshedBody).toMatchObject({
      username: "octocat",
      prs: 12,
      topLanguage: "Rust",
      fromCache: false,
    });

    mocks.githubRequest.mockClear();
    const cachedAfterRefresh = await GET(
      request("http://localhost/api/metrics/compare?username=octocat")
    );
    expect(cachedAfterRefresh.status).toBe(200);
    expect(await cachedAfterRefresh.json()).toMatchObject({
      prs: 12,
      topLanguage: "Rust",
      fromCache: true,
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 429 when GitHub rate limit is hit", async () => {
    mocks.githubRequest.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 60)
    );

    const res = await GET(
      request(
        "http://localhost/api/metrics/compare?username=octocat&refresh=true"
      )
    );
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });
});
