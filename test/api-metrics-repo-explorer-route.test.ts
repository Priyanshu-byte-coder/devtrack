import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repo-explorer/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  fetchUserRepos: vi.fn(),
  collectAuthorCommits: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: mocks.getAllAccounts,
}));
vi.mock("@/lib/github", () => ({ fetchUserRepos: mocks.fetchUserRepos }));
vi.mock("@/lib/github-search", () => ({
  collectAuthorCommits: mocks.collectAuthorCommits,
  requireUnthrottled: (result: unknown) => result,
  resetCommitTimelines: vi.fn(),
}));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  metricsCacheKey: (_user: string, _endpoint: string, params: object) =>
    JSON.stringify(params),
  withMetricsCache: async (_options: unknown, load: () => Promise<unknown>) =>
    load(),
}));

const primary = {
  githubId: "gh-primary",
  githubLogin: "primary",
  token: "token-primary",
};
const linked = {
  githubId: "gh-linked",
  githubLogin: "linked",
  token: "token-linked",
};

function repo(id: number, full_name: string) {
  const name = full_name.split("/")[1];
  return {
    id,
    name,
    full_name,
    html_url: "https://github.com/" + full_name,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    language: "TypeScript",
    private: false,
    open_issues_count: 0,
    stargazers_count: 0,
    pushed_at: "2026-01-01T00:00:00Z",
  };
}

function request(accountId?: string) {
  const query = accountId ? "?accountId=" + encodeURIComponent(accountId) : "";
  return new NextRequest("http://localhost/api/metrics/repo-explorer" + query);
}

describe("GET /api/metrics/repo-explorer account scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue({
      session: { githubId: primary.githubId, githubLogin: primary.githubLogin },
      accessToken: primary.token,
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.getAllAccounts.mockResolvedValue([primary, linked]);
    mocks.fetchUserRepos.mockImplementation((token: string) =>
      Promise.resolve([
        repo(
          token === linked.token ? 2 : 1,
          token === linked.token ? "linked/only" : "primary/only"
        ),
      ])
    );
    mocks.collectAuthorCommits.mockImplementation(
      (_login: string, _since: string, token: string) =>
        Promise.resolve({
          items: [
            {
              commit: { author: { date: "2026-12-05T12:00:00Z" } },
              repository: {
                full_name:
                  token === linked.token ? "linked/only" : "primary/only",
              },
            },
          ],
          total: 1,
          complete: true,
        })
    );
  });

  it("uses the linked account token and login when selected", async () => {
    const response = await GET(request(linked.githubId));

    expect(response.status).toBe(200);
    expect(mocks.fetchUserRepos).toHaveBeenCalledWith(linked.token, {
      perPage: 100,
      maxPages: 10,
    });
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      linked.githubLogin,
      expect.any(String),
      linked.token,
      { fresh: false }
    );
    expect(
      (await response.json()).repos.map(
        (item: { fullName: string }) => item.fullName
      )
    ).toEqual(["linked/only"]);
  });

  it("filters repository lists and commit activity to the selected organization", async () => {
    mocks.fetchUserRepos.mockResolvedValue([
      repo(3, "acme/project"),
      repo(4, "another/project"),
    ]);
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: "2026-12-05T12:00:00Z" } },
          repository: { full_name: "acme/project" },
        },
        {
          commit: { author: { date: "2026-12-05T12:00:00Z" } },
          repository: { full_name: "another/project" },
        },
      ],
      total: 2,
      complete: true,
    });

    const response = await GET(request("org:gh-linked:acme"));

    expect(response.status).toBe(200);
    expect(mocks.fetchUserRepos).toHaveBeenCalledWith(linked.token, {
      perPage: 100,
      maxPages: 10,
    });
    expect(
      (await response.json()).repos.map(
        (item: { fullName: string }) => item.fullName
      )
    ).toEqual(["acme/project"]);
  });

  it("merges repositories from all accounts in Combined view", async () => {
    const response = await GET(request("combined"));

    expect(response.status).toBe(200);
    expect(mocks.fetchUserRepos).toHaveBeenCalledTimes(2);
    expect(
      (await response.json()).repos
        .map((item: { fullName: string }) => item.fullName)
        .sort()
    ).toEqual(["linked/only", "primary/only"]);
  });

  it("rejects malformed organization scopes and unlinked account IDs", async () => {
    expect((await GET(request("org::acme"))).status).toBe(400);
    expect((await GET(request("gh-not-linked"))).status).toBe(404);
  });
});

describe("GET /api/metrics/repo-explorer activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-17T20:00:00Z"));
    mocks.getSessionWithToken.mockResolvedValue({
      session: { githubId: primary.githubId, githubLogin: primary.githubLogin },
      accessToken: primary.token,
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.getAllAccounts.mockResolvedValue([primary]);
    mocks.fetchUserRepos.mockResolvedValue([repo(1, "primary/only")]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("puts a commit on its UTC day, not the author's local date", async () => {
    // Commit search keeps the author's offset: this is today (2026-06-17) in
    // UTC, though the local date is already 2026-06-18.
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: "2026-06-18T01:00:00+05:30" } },
          repository: { full_name: "primary/only" },
        },
      ],
      total: 1,
      complete: true,
    });

    const body = await (await GET(request())).json();
    const activity = body.repos[0].activity7d;

    expect(activity.at(-1).commits).toBe(1);
  });

  it("formats 7-day activity labels using UTC weekdays regardless of host timezone", async () => {
    // 2026-06-17 is a Wednesday in UTC; without timeZone: "UTC", negative UTC
    // offsets like America/New_York shift YYYY-MM-DD midnight back one weekday.
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: "2026-06-17T02:00:00Z" } },
          repository: { full_name: "primary/only" },
        },
        {
          commit: { author: { date: "2026-06-11T23:59:59Z" } },
          repository: { full_name: "primary/only" },
        },
      ],
      total: 2,
      complete: true,
    });

    const body = await (await GET(request())).json();

    expect(body.repos[0].activity7d).toEqual([
      { day: "Thu", commits: 1 },
      { day: "Fri", commits: 0 },
      { day: "Sat", commits: 0 },
      { day: "Sun", commits: 0 },
      { day: "Mon", commits: 0 },
      { day: "Tue", commits: 0 },
      { day: "Wed", commits: 1 },
    ]);
  });

  it("builds consecutive UTC date buckets across a local DST fallback boundary", async () => {
    // In America/New_York, 2026-11-02T00:30:00Z is 2026-11-01T19:30:00-05:00.
    // Local setDate()/getDate() crosses DST back to 2026-10-31T23:30:00Z and
    // skips the 2026-11-01 UTC bucket entirely.
    vi.setSystemTime(new Date("2026-11-02T00:30:00Z"));
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: "2026-11-01T12:00:00Z" } },
          repository: { full_name: "primary/only" },
        },
        {
          commit: { author: { date: "2026-11-02T00:15:00Z" } },
          repository: { full_name: "primary/only" },
        },
      ],
      total: 2,
      complete: true,
    });

    const body = await (await GET(request())).json();

    expect(body.repos[0].activity7d).toEqual([
      { day: "Tue", commits: 0 },
      { day: "Wed", commits: 0 },
      { day: "Thu", commits: 0 },
      { day: "Fri", commits: 0 },
      { day: "Sat", commits: 0 },
      { day: "Sun", commits: 1 },
      { day: "Mon", commits: 1 },
    ]);
  });
});
