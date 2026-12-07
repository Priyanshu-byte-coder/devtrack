import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/languages/route";
import { cacheDelete, metricsCacheKey } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits: mocks.collectAuthorCommits,
  };
});

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

describe("GET /api/metrics/languages cache integrity", () => {
  const userId = "gh-lang-cache-1";

  beforeEach(async () => {
    vi.clearAllMocks();
    await cacheDelete(
      metricsCacheKey(userId, "languages", { accountId: undefined, days: 90 })
    );
    await cacheDelete(
      metricsCacheKey(userId, "repo_languages" as never, {
        repoName: "octocat/ok-repo",
      })
    );
    await cacheDelete(
      metricsCacheKey(userId, "repo_languages" as never, {
        repoName: "octocat/flaky-repo",
      })
    );

    mocks.getServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "octocat",
      githubId: userId,
    });

    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: new Date().toISOString() } },
          repository: { full_name: "octocat/ok-repo" },
        },
        {
          commit: { author: { date: new Date().toISOString() } },
          repository: { full_name: "octocat/flaky-repo" },
        },
      ],
    });
  });

  it("does not cache failed per-repo language responses or incomplete aggregates", async () => {
    let flakyShouldFail = true;
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("octocat/ok-repo")) {
        return new Response(JSON.stringify({ TypeScript: 1000 }), {
          status: 200,
        });
      }
      if (flakyShouldFail) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(JSON.stringify({ Rust: 500 }), { status: 200 });
    });

    const firstRes = await GET(
      new NextRequest("http://localhost/api/metrics/languages")
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.isComplete).toBe(false);
    expect(firstBody.failedRepositoriesCount).toBe(1);
    expect(firstBody.languages.map((l: { name: string }) => l.name)).toEqual([
      "TypeScript",
    ]);

    flakyShouldFail = false;

    const retryRes = await GET(
      new NextRequest("http://localhost/api/metrics/languages")
    );
    expect(retryRes.status).toBe(200);
    const retryBody = await retryRes.json();
    expect(retryBody.isComplete).toBe(true);
    expect(retryBody.failedRepositoriesCount).toBe(0);
    const langNames = retryBody.languages.map((l: { name: string }) => l.name);
    expect(langNames).toHaveLength(2);
    expect(langNames).toEqual(expect.arrayContaining(["TypeScript", "Rust"]));
  });
});
