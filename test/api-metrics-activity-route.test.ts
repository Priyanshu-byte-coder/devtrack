import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/activity/route";
import { cacheDelete, metricsCacheKey } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  fetchUserEvents: vi.fn(),
  githubGraphQL: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
  getAllAccounts: mocks.getAllAccounts,
}));

vi.mock("@/lib/github", () => ({
  GITHUB_API: "https://api.github.com",
  fetchUserEvents: mocks.fetchUserEvents,
}));

vi.mock("@/lib/github-fetch", () => ({
  githubGraphQL: mocks.githubGraphQL,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: vi.fn() },
}));

function makePushEvent(index: number) {
  return {
    id: `evt-${index}`,
    type: "PushEvent",
    created_at: new Date(
      Date.UTC(2026, 10, 20 - index, 12, 0, 0)
    ).toISOString(),
    repo: { name: `octocat/repo-${index}` },
    payload: {
      ref: "refs/heads/main",
      head: `sha-${index}`,
      commits: [{ sha: `sha-${index}` }],
    },
  };
}

describe("GET /api/metrics/activity", () => {
  const githubId = "gh-activity-1";

  beforeEach(async () => {
    vi.clearAllMocks();
    await cacheDelete(
      metricsCacheKey(githubId, "activity", { accountId: undefined })
    );

    mocks.getSessionWithToken.mockResolvedValue({
      session: {
        githubId,
        githubLogin: "octocat",
      },
      accessToken: "test-token",
    });

    mocks.githubGraphQL.mockResolvedValue({
      viewer: { repositoryDiscussionComments: { nodes: [] } },
    });

    mocks.fetchUserEvents.mockResolvedValue([
      makePushEvent(0),
      makePushEvent(1),
      makePushEvent(2),
      makePushEvent(3),
      makePushEvent(4),
    ]);
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getSessionWithToken.mockResolvedValue(null);

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/activity")
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("paginates cached activity without mutating the cached items array", async () => {
    const page1Res = await GET(
      new NextRequest("http://localhost/api/metrics/activity?limit=2&offset=0")
    );
    expect(page1Res.status).toBe(200);
    const page1 = await page1Res.json();
    expect(page1.items.map((item: { repo: string }) => item.repo)).toEqual([
      "octocat/repo-0",
      "octocat/repo-1",
    ]);

    const page2Res = await GET(
      new NextRequest("http://localhost/api/metrics/activity?limit=2&offset=2")
    );
    expect(page2Res.status).toBe(200);
    const page2 = await page2Res.json();
    expect(page2.items.map((item: { repo: string }) => item.repo)).toEqual([
      "octocat/repo-2",
      "octocat/repo-3",
    ]);

    const fullRes = await GET(
      new NextRequest("http://localhost/api/metrics/activity?limit=10&offset=0")
    );
    expect(fullRes.status).toBe(200);
    const full = await fullRes.json();
    expect(full.items).toHaveLength(5);

    expect(mocks.fetchUserEvents).toHaveBeenCalledTimes(1);
  });
});
