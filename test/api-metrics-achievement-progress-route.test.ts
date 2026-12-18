import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/achievement-progress/route";
import { getServerSession } from "@/lib/server-session";
import { githubRequest } from "@/lib/github-request";
import { resolveAppUser } from "@/lib/resolve-user";
import { withMetricsCache } from "@/lib/metrics-cache";
import { syncGitHubAchievementsForUser } from "@/lib/github-achievements";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    withMetricsCache: vi.fn((_opts, fn: () => Promise<unknown>) => fn()),
  };
});

function makeRequest(query = ""): NextRequest {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(
    `http://localhost:3000/api/metrics/achievement-progress${suffix}`
  );
}

describe("GET /api/metrics/achievement-progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(withMetricsCache).mockImplementation((_opts, fn) => fn());
    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "gho_test_token",
      githubId: "12345",
      githubLogin: "octocat",
    } as never);
    vi.mocked(resolveAppUser).mockResolvedValue({
      id: "user_1",
      username: "octocat",
    } as never);
    vi.mocked(syncGitHubAchievementsForUser).mockResolvedValue({
      achievements: [],
      syncedAt: null,
      error: null,
    });
  });

  it("returns 401 when there is no session", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);

    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 when GitHub rejects the token", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response("Bad credentials", { status: 401 })
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("degrades gracefully with 200 when GitHub GraphQL returns an error", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({ errors: [{ message: "GraphQL failed" }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        }
      )
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    consoleSpy.mockRestore();
  });

  it("returns 200 with achievement progress on the happy path", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              pullRequests: { totalCount: 15 },
              repositoryDiscussionComments: { totalCount: 3 },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
  });

  it("keeps progress toward the next tier for an unlocked achievement", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              pullRequests: { totalCount: 15 },
              repositoryDiscussionComments: { totalCount: 3 },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.mocked(syncGitHubAchievementsForUser).mockResolvedValue({
      achievements: [
        {
          slug: "pull-shark",
          title: "Pull Shark",
          description: "Merged pull requests",
          imageUrl: "https://github.com/images/pull-shark.png",
          url: "https://github.com/octocat?achievement=pull-shark",
        },
      ],
      syncedAt: "2026-12-09T00:00:00.000Z",
      error: null,
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{
      slug: string;
      nextMilestone?: { tier: string; threshold: number };
      progressDescription?: string;
    }>;
    const pullShark = body.find(({ slug }) => slug === "pull-shark");
    expect(pullShark?.nextMilestone).toEqual({ tier: "Silver", threshold: 16 });
    expect(pullShark?.progressDescription).toBe("15 / 16 merged PRs");
    expect(body.map(({ slug }) => slug)).toContain("galaxy-brain");
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledWith({
      userId: "user_1",
      githubLogin: "octocat",
      token: "gho_test_token",
    });
  });

  it("omits unlocked single-tier achievements from the route response", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              pullRequests: { totalCount: 15 },
              repositoryDiscussionComments: { totalCount: 3 },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.mocked(syncGitHubAchievementsForUser).mockResolvedValue({
      achievements: [
        {
          slug: "quickdraw",
          title: "Quickdraw",
          description:
            "Closed an issue or pull request within 5 minutes of opening",
          imageUrl: "https://github.com/images/quickdraw.png",
          url: "https://github.com/octocat?achievement=quickdraw",
        },
      ],
      syncedAt: "2026-12-09T00:00:00.000Z",
      error: null,
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ slug: string }>;
    expect(body.map(({ slug }) => slug)).not.toContain("quickdraw");
    expect(body.map(({ slug }) => slug)).toContain("pull-shark");
  });

  it("keeps serving progress if achievement sync fails", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              pullRequests: { totalCount: 15 },
              repositoryDiscussionComments: { totalCount: 3 },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.mocked(syncGitHubAchievementsForUser).mockRejectedValue(
      new Error("Achievement source unavailable")
    );
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ slug: string }>;
    expect(body.map(({ slug }) => slug)).toContain("pull-shark");
    consoleSpy.mockRestore();
  });

  it("does not leak an unhandled rejection when metrics returns 401 and achievement sync rejects", async () => {
    const syncError = new Error("Achievement source unavailable");
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.on("unhandledRejection", onUnhandled);

    try {
      vi.mocked(githubRequest).mockResolvedValue(
        new Response("Bad credentials", { status: 401 })
      );
      vi.mocked(syncGitHubAchievementsForUser).mockRejectedValue(syncError);

      const res = await GET(makeRequest());
      await new Promise((resolve) => setImmediate(resolve));

      expect(res.status).toBe(401);
      expect(unhandled).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(
        "[achievement-progress] achievement sync error",
        syncError
      );
    } finally {
      process.off("unhandledRejection", onUnhandled);
      consoleSpy.mockRestore();
    }
  });

  it("does not leak an unhandled rejection when metrics returns 429 and achievement sync rejects", async () => {
    const syncError = new Error("Achievement source rate limited");
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.on("unhandledRejection", onUnhandled);

    try {
      vi.mocked(githubRequest).mockRejectedValue(
        new GitHubRateLimitError(new Date(Date.now() + 60_000), 60)
      );
      vi.mocked(syncGitHubAchievementsForUser).mockRejectedValue(syncError);

      const res = await GET(makeRequest());
      await new Promise((resolve) => setImmediate(resolve));

      expect(res.status).toBe(429);
      expect(unhandled).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(
        "[achievement-progress] achievement sync error",
        syncError
      );
    } finally {
      process.off("unhandledRejection", onUnhandled);
      consoleSpy.mockRestore();
    }
  });
});
