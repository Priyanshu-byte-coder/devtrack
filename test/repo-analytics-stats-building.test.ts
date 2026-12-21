import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repo-analytics/route";

const mocks = vi.hoisted(() => ({ githubRequest: vi.fn() }));

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn().mockResolvedValue({
    accessToken: "token",
    githubId: "1",
    githubLogin: "octocat",
  }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
// isSafeUrl resolves api.github.com over real DNS; its own tests cover it.
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

const WEEK = { week: 1767225600, total: 7 };
let statsReady = false;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function load(repo: string) {
  const res = await GET(
    new NextRequest(
      `http://localhost/api/metrics/repo-analytics?repo=octocat/${repo}`
    )
  );
  return res.json();
}

describe("GET /api/metrics/repo-analytics while GitHub computes stats", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    statsReady = false;
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/stats/commit_activity"))
        return statsReady ? json([WEEK]) : json({}, 202);
      if (url.endsWith("/graphql")) return json({ data: { repository: { issues: { totalCount: 0 } } } });
      if (url.includes("/pulls")) return json([]);
      if (url.includes("/contributors")) return json([]);
      if (url.includes("/languages")) return json({});
      return json({ name: "repo", open_issues_count: 0 });
    });
  });

  afterEach(() => vi.useRealTimers());

  it("asks GitHub again a minute later instead of keeping the placeholder", async () => {
    expect((await load("pending")).statsBuilding).toBe(true);

    statsReady = true;
    vi.advanceTimersByTime(61_000);
    const body = await load("pending");

    expect(body.statsBuilding).toBeUndefined();
    expect(body.timeline).toEqual([{ date: "Jan 1", events: 7 }]);
  });

  it("still caches a finished response for the hour", async () => {
    statsReady = true;
    await load("ready");
    const calls = mocks.githubRequest.mock.calls.length;

    vi.advanceTimersByTime(30 * 60_000);
    await load("ready");

    expect(mocks.githubRequest).toHaveBeenCalledTimes(calls);
  });
});
