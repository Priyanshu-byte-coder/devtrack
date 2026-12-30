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
const CONTRIBUTOR = {
  login: "octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/1",
  contributions: 12,
};
let statsReady = false;
let contribStatus = 200;
let langStatus = 200;
let activityStatus = 200;
let pullsStatus = 200;
let openIssuesCount: number | null = 0;

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function load(repo: string) {
  const res = await GET(
    new NextRequest(
      `http://localhost/api/metrics/repo-analytics?repo=octocat/${repo}`
    )
  );
  expect(res.status).toBe(200);
  return res.json();
}

describe("GET /api/metrics/repo-analytics while GitHub computes stats", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    statsReady = false;
    contribStatus = 200;
    langStatus = 200;
    activityStatus = 200;
    pullsStatus = 200;
    openIssuesCount = 0;
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/stats/commit_activity")) {
        if (activityStatus !== 200) return json({}, activityStatus);
        return statsReady ? json([WEEK]) : json({}, 202);
      }
      if (url.endsWith("/graphql")) {
        return openIssuesCount === null
          ? json({}, 500)
          : json({
              data: { repository: { issues: { totalCount: openIssuesCount } } },
            });
      }
      if (url.includes("/pulls?")) {
        return pullsStatus === 200
          ? json([{ id: 1 }, { id: 2 }], 200)
          : json({}, pullsStatus);
      }
      if (url.includes("/contributors")) {
        return contribStatus === 200
          ? json([CONTRIBUTOR])
          : json({}, contribStatus);
      }
      if (url.includes("/languages")) {
        return langStatus === 200
          ? json({ TypeScript: 100 })
          : json({}, langStatus);
      }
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

  it("keeps the 30-second TTL when openIssues lookup fails", async () => {
    statsReady = true;
    openIssuesCount = null;
    expect((await load("issues-fail")).overview.openIssues).toBeNull();

    openIssuesCount = 4;
    vi.advanceTimersByTime(31_000);
    expect((await load("issues-fail")).overview.openIssues).toBe(4);
  });

  it("caches a failed /contributors response for only 30 seconds and recovers", async () => {
    statsReady = true;
    contribStatus = 500;
    const first = await load("contrib-fail");
    expect(first.contributors).toEqual([]);
    const callsAfterFirst = mocks.githubRequest.mock.calls.length;

    contribStatus = 200;
    vi.advanceTimersByTime(20_000);
    expect((await load("contrib-fail")).contributors).toEqual([]);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(callsAfterFirst);

    vi.advanceTimersByTime(11_000);
    const recovered = await load("contrib-fail");
    expect(recovered.contributors).toEqual([
      {
        login: "octocat",
        avatarUrl: "https://avatars.githubusercontent.com/u/1",
        contributions: 12,
      },
    ]);
  });

  it("caches a failed /languages response for only 30 seconds and recovers", async () => {
    statsReady = true;
    langStatus = 503;
    expect((await load("lang-fail")).languageBreakdown).toEqual([]);
    const callsAfterFirst = mocks.githubRequest.mock.calls.length;

    langStatus = 200;
    vi.advanceTimersByTime(20_000);
    expect((await load("lang-fail")).languageBreakdown).toEqual([]);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(callsAfterFirst);

    vi.advanceTimersByTime(11_000);
    const recovered = await load("lang-fail");
    expect(recovered.languageBreakdown).toEqual([
      expect.objectContaining({ name: "TypeScript", percentage: 100 }),
    ]);
  });

  it("caches a failed /pulls response for only 30 seconds and recovers", async () => {
    statsReady = true;
    pullsStatus = 500;
    expect((await load("pr-fail")).prActivity).toEqual({ total: 0 });
    const callsAfterFirst = mocks.githubRequest.mock.calls.length;

    pullsStatus = 200;
    vi.advanceTimersByTime(20_000);
    expect((await load("pr-fail")).prActivity).toEqual({ total: 0 });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(callsAfterFirst);

    vi.advanceTimersByTime(11_000);
    const recovered = await load("pr-fail");
    expect(recovered.prActivity).toEqual({ total: 2 });
  });

  it("caches a non-202 failed /stats/commit_activity response for only 30 seconds and recovers", async () => {
    statsReady = true;
    activityStatus = 502;
    const first = await load("activity-fail");
    expect(first.statsBuilding).toBeUndefined();
    expect(
      first.timeline.every((point: { events: number }) => point.events === 0)
    ).toBe(true);
    const callsAfterFirst = mocks.githubRequest.mock.calls.length;

    activityStatus = 200;
    vi.advanceTimersByTime(20_000);
    const stillCached = await load("activity-fail");
    expect(
      stillCached.timeline.every(
        (point: { events: number }) => point.events === 0
      )
    ).toBe(true);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(callsAfterFirst);

    vi.advanceTimersByTime(11_000);
    const recovered = await load("activity-fail");
    expect(recovered.statsBuilding).toBeUndefined();
    expect(recovered.timeline).toEqual([{ date: "Jan 1", events: 7 }]);
  });

  it("still caches genuinely empty HTTP 200 responses for the hour", async () => {
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/stats/commit_activity")) return json([]);
      if (url.endsWith("/graphql")) {
        return json({ data: { repository: { issues: { totalCount: 0 } } } });
      }
      if (url.includes("/pulls")) return json([]);
      if (url.includes("/contributors")) return json([]);
      if (url.includes("/languages")) return json({});
      return json({ name: "empty-repo", open_issues_count: 0 });
    });

    const first = await load("empty-ok");
    expect(first.contributors).toEqual([]);
    expect(first.languageBreakdown).toEqual([]);
    expect(first.prActivity).toEqual({ total: 0 });
    const calls = mocks.githubRequest.mock.calls.length;

    vi.advanceTimersByTime(30 * 60_000);
    await load("empty-ok");

    expect(mocks.githubRequest).toHaveBeenCalledTimes(calls);
  });
});
