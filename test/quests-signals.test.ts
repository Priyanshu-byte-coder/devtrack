import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));

import { syncGoalsForUser } from "@/lib/goals-sync";
import { GOAL_SYNC_UNITS, goalSearchRequest } from "@/lib/goals-sync-utils";
import {
  backlogQueries,
  fetchQuestSignals,
  summariseBacklog,
} from "@/lib/quests/signals";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

const queryOf = (url: string) => new URL(url).searchParams.get("q")!;

beforeEach(() => {
  mocks.githubRequest.mockReset();
  mocks.from.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("goalSearchRequest", () => {
  it("asks GitHub exactly what goal sync asks, for every unit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
    const periodStart = "2026-12-01T09:30:00.000Z";
    const goals = GOAL_SYNC_UNITS.flatMap((unit, i) => [
      {
        id: `${unit}`,
        unit,
        repo: null,
        period_start: periodStart,
        recurrence: "none",
        created_at: periodStart,
      },
      {
        id: `${unit}-repo`,
        unit,
        repo: `octo-org/repo-${i}`,
        period_start: periodStart,
        recurrence: "none",
        created_at: periodStart,
      },
    ]);
    const update = { eq: vi.fn().mockReturnThis() };
    update.eq.mockImplementation(() =>
      Object.assign(Promise.resolve({ error: null }), update)
    );
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: goals, error: null }),
      update: vi.fn(() => update),
    });
    mocks.githubRequest.mockImplementation(async () =>
      json({ total_count: 1, incomplete_results: false })
    );

    await syncGoalsForUser("user-1", "octocat", "token");

    const sent = mocks.githubRequest.mock.calls.map(([url]) => {
      const u = new URL(url as string);
      return {
        endpoint: u.pathname.split("/").pop(),
        q: u.searchParams.get("q"),
      };
    });
    const range = `${periodStart}..2026-12-05T12:00:00.000Z`;
    const expected = goals.map((g) =>
      goalSearchRequest(g.unit, "octocat", range, g.repo)
    );
    expect(sent).toEqual(expected);
  });
});

describe("backlogQueries", () => {
  it("only ever looks at public repositories", () => {
    for (const q of Object.values(backlogQueries("octocat"))) {
      expect(q).toContain("is:public");
    }
  });

  it("splits own and open-source PRs so one PR never backs two quests", () => {
    const { ownOpenPRs, ossOpenPRs } = backlogQueries("octocat");
    expect(ownOpenPRs).toContain(" user:octocat");
    expect(ossOpenPRs).toContain(" -user:octocat");
  });
});

describe("summariseBacklog", () => {
  it("finds the repo holding the most items", () => {
    const item = (repo: string) => ({
      repository_url: `https://api.github.com/repos/${repo}`,
    });
    expect(
      summariseBacklog({
        total_count: 7,
        items: [
          item("a/one"),
          item("b/two"),
          item("b/two"),
          { repository_url: "nonsense" },
        ],
      })
    ).toEqual({ count: 7, topRepo: "b/two", topRepoCount: 2 });
    expect(summariseBacklog({ total_count: 0, items: [] })).toEqual({
      count: 0,
      topRepo: null,
      topRepoCount: 0,
    });
  });
});

describe("fetchQuestSignals", () => {
  const now = new Date("2026-12-05T12:00:00.000Z");

  it("reads six baseline counts and four public backlogs, one at a time", async () => {
    const totals: Record<string, number> = {
      "author-date": 40,
      "is:merged merged": 6,
      "reviewed-by": 4,
      "state:closed": 2,
      "type:issue created": 1,
    };
    mocks.githubRequest.mockImplementation(async (url: string) => {
      const q = queryOf(url);
      if (q.includes("review-requested")) {
        return json({
          total_count: 5,
          items: Array(3).fill({
            repository_url: "https://api.github.com/repos/octo-org/api",
          }),
        });
      }
      if (q.includes("is:open")) return json({ total_count: 0, items: [] });
      if (q.includes("-user:")) return json({ total_count: 3 });
      const key = Object.keys(totals).find((k) => q.includes(k));
      return json({ total_count: key ? totals[key] : 0 });
    });

    const signals = await fetchQuestSignals("octocat", "token", now);

    expect(mocks.githubRequest).toHaveBeenCalledTimes(10);
    expect(signals.baseline).toEqual({
      commits: 40,
      prs: 6,
      reviews: 4,
      issues_closed: 2,
      issues_opened: 1,
      open_source_prs: 3,
    });
    expect(signals.reviewsWaiting).toEqual({
      count: 5,
      topRepo: "octo-org/api",
      topRepoCount: 3,
    });
    expect(queryOf(mocks.githubRequest.mock.calls[0][0])).toBe(
      "author:octocat author-date:2026-11-07T12:00:00.000Z..2026-12-05T12:00:00.000Z"
    );
    const [, init] = mocks.githubRequest.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer token");
  });

  it("never turns a partial count into a target", async () => {
    mocks.githubRequest.mockResolvedValue(
      json({ total_count: 3, incomplete_results: true })
    );
    await expect(fetchQuestSignals("octocat", "token", now)).rejects.toThrow(
      "incomplete"
    );
  });

  it("reports an expired token", async () => {
    mocks.githubRequest.mockResolvedValue(
      json({ message: "Bad credentials" }, { status: 401 })
    );
    await expect(
      fetchQuestSignals("octocat", "token", now)
    ).rejects.toBeInstanceOf(GitHubAuthError);
  });

  it("reports GitHub's rate limit", async () => {
    mocks.githubRequest.mockResolvedValue(
      json(
        { message: "API rate limit exceeded" },
        {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(now.getTime() / 1000) + 60),
          },
        }
      )
    );
    await expect(
      fetchQuestSignals("octocat", "token", now)
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
  });
});
