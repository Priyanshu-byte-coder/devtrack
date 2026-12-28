import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/github-request", () => ({
  githubRequest: (input: string | URL | Request, init?: RequestInit) =>
    fetch(input, init),
}));

import {
  collectAuthorCommits,
  resetCommitTimelines,
  scopeCommits,
} from "@/lib/github-search";
import { customRangeSince } from "@/lib/request-time-zone";

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString();
const dateOnly = (n: number) => daysAgo(n).slice(0, 10);

function respond(data: unknown) {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function history(nodes: string[], next: string | null = null) {
  return {
    defaultBranchRef: {
      target: {
        history: {
          pageInfo: { hasNextPage: next !== null, endCursor: next },
          nodes: nodes.map((date, i) => ({
            oid: `${date}-${i}`,
            messageHeadline: "msg",
            url: "u",
            authoredDate: date,
          })),
        },
      },
    },
  };
}

describe("collectAuthorCommits GraphQL timeline", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    resetCommitTimelines();
  });

  function serve(
    repos: string[],
    pages: Record<string, Array<ReturnType<typeof history> | null>>,
    totals?: { year?: number; recent?: number }
  ) {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      if (query.includes("query CommitRepos"))
        return respond({
          user: {
            id: "U_1",
            year: {
              totalRepositoriesWithContributedCommits:
                totals?.year ?? repos.length,
              commitContributionsByRepository: repos.map((nameWithOwner) => ({
                repository: { nameWithOwner },
              })),
            },
            recent: {
              totalRepositoriesWithContributedCommits: totals?.recent ?? 1,
              commitContributionsByRepository: [
                { repository: { nameWithOwner: repos[0] } },
              ],
            },
          },
        });
      const data: Record<string, unknown> = {};
      for (let i = 0; variables[`o${i}`] !== undefined; i++) {
        const name = `${variables[`o${i}`]}/${variables[`n${i}`]}`;
        const page = variables[`a${i}`] ? 1 : 0;
        const entry = pages[name][page];
        data[`r${i}`] = entry && {
          nameWithOwner: name,
          url: `https://github.com/${name}`,
          description: null,
          ...entry,
        };
      }
      return respond(data);
    });
  }

  it("follows history cursors, marks missing repos incomplete and filters to the window", async () => {
    serve(["a/one", "b/two", "c/gone"], {
      "a/one": [
        history([daysAgo(1), daysAgo(40)], "cursor"),
        history([daysAgo(100)]),
      ],
      "b/two": [history([daysAgo(5)])],
      "c/gone": [null],
    });

    const result = await collectAuthorCommits("Alice", dateOnly(60), "tok");

    expect(result.complete).toBe(false);
    expect(result.partialReason).toBe(
      "Some repositories were missing or inaccessible"
    );
    expect(result.items.map((item) => item.commit.author.date)).toEqual(
      [daysAgo(1), daysAgo(5), daysAgo(40)].map((d) =>
        expect.stringContaining(d.slice(0, 10))
      )
    );
    // 1 repo discovery + first history batch + one follow-up page for a/one
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const discovery = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(discovery.variables.login).toBe("alice");
  });

  it("marks complete when all discovered repositories return history", async () => {
    serve(["a/one", "b/two"], {
      "a/one": [history([daysAgo(1)])],
      "b/two": [history([daysAgo(5)])],
    });

    const result = await collectAuthorCommits("alice", dateOnly(60), "tok");

    expect(result.complete).toBe(true);
    expect(result.partialReason).toBeUndefined();
    expect(result.items).toHaveLength(2);
  });

  it("marks incomplete when repositories exceed the 100-repository limit, even for shorter windows", async () => {
    serve(
      ["a/one"],
      { "a/one": [history([daysAgo(1), daysAgo(45)])] },
      { year: 105, recent: 1 }
    );

    const result = await collectAuthorCommits("alice", dateOnly(30), "tok");

    expect(result.complete).toBe(false);
    expect(result.partialReason).toBe(
      "Commit history exceeds the 100-repository limit"
    );
    expect(result.items).toHaveLength(1);
  });

  it("serves every window from one timeline", async () => {
    serve(["a/one"], { "a/one": [history([daysAgo(1), daysAgo(200)])] });

    const year = await collectAuthorCommits("alice", dateOnly(365), "tok");
    const month = await collectAuthorCommits("alice", dateOnly(30), "tok");

    expect(year.items).toHaveLength(2);
    expect(month.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not use search quota when a token is available", async () => {
    serve(["a/one"], { "a/one": [history([daysAgo(1)])] });
    await collectAuthorCommits("alice", dateOnly(90), "tok");
    for (const [url] of fetchMock.mock.calls)
      expect(String(url)).toBe("https://api.github.com/graphql");
  });

  it("preserves a local-first-day commit when the since date is padded for a positive offset", async () => {
    const fromDate = dateOnly(30);
    // 21:30 UTC the previous day is 03:00 on `fromDate` in Asia/Kolkata.
    const boundary = `${dateOnly(31)}T21:30:00Z`;
    serve(["a/one"], { "a/one": [history([boundary, daysAgo(10)])] });

    const paddedSince = customRangeSince(fromDate, "Asia/Kolkata");
    const padded = await collectAuthorCommits("alice", paddedSince, "tok");
    expect(padded.items.map((item) => item.commit.author.date)).toContain(
      boundary
    );

    resetCommitTimelines();
    const raw = await collectAuthorCommits("alice", fromDate, "tok");
    expect(raw.items.map((item) => item.commit.author.date)).not.toContain(
      boundary
    );
  });

  it("bounds only recent with a day-aligned UTC+14 to date and includes recent-only repositories", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const recentOnlyCommit = "2026-12-28T20:00:00Z";
    const yearCommit = "2026-12-20T10:00:00Z";
    const requests: Array<{
      query: string;
      variables: Record<string, unknown>;
    }> = [];

    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        query: string;
        variables: Record<string, unknown>;
      };
      if (body.query.includes("query CommitRepos")) {
        requests.push(body);
        return respond({
          user: {
            id: "U_1",
            year: {
              totalRepositoriesWithContributedCommits: 1,
              commitContributionsByRepository: [
                { repository: { nameWithOwner: "alice/old-repo" } },
              ],
            },
            recent: {
              totalRepositoriesWithContributedCommits: 1,
              commitContributionsByRepository: [
                { repository: { nameWithOwner: "alice/new-utc-plus-repo" } },
              ],
            },
          },
        });
      }

      const data: Record<string, unknown> = {};
      for (let i = 0; body.variables[`o${i}`] !== undefined; i++) {
        const name = `${body.variables[`o${i}`]}/${body.variables[`n${i}`]}`;
        data[`r${i}`] = {
          nameWithOwner: name,
          url: `https://github.com/${name}`,
          description: null,
          ...history(
            name === "alice/new-utc-plus-repo"
              ? [recentOnlyCommit]
              : [yearCommit]
          ),
        };
      }
      return respond(data);
    });

    try {
      vi.setSystemTime(new Date("2026-12-28T00:01:00Z"));
      const morning = await collectAuthorCommits<{
        commit: { author: { date: string } };
        repository: { full_name: string };
      }>("alice", "2026-12-01", "tok");

      resetCommitTimelines();
      vi.setSystemTime(new Date("2026-12-28T23:59:00Z"));
      const night = await collectAuthorCommits<{
        commit: { author: { date: string } };
        repository: { full_name: string };
      }>("alice", "2026-12-01", "tok");

      expect(requests).toHaveLength(2);
      for (const req of requests) {
        expect(req.query).toContain("$to: DateTime!");
        expect(req.query).toContain(
          "year: contributionsCollection(from: $year)"
        );
        expect(req.query).toContain(
          "recent: contributionsCollection(from: $recent, to: $to)"
        );
        expect(req.variables.to).toBe("2026-12-29T23:59:59.999Z");
      }

      expect(
        Date.parse(String(requests[1].variables.to))
      ).toBeGreaterThanOrEqual(
        Date.parse("2026-12-28T23:59:00Z") + 14 * 3_600_000
      );
      expect(morning.items.map((item) => item.repository.full_name)).toContain(
        "alice/new-utc-plus-repo"
      );
      expect(night.items.map((item) => item.commit.author.date)).toContain(
        recentOnlyCommit
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("scopeCommits", () => {
  const at = (date: string, full_name: string) => ({
    commit: { author: { date } },
    repository: { full_name },
  });
  const items = [
    at("2026-03-02T10:00:00Z", "Acme/api"),
    at("2026-03-01T10:00:00Z", "acme/web"),
    at("2026-02-01T10:00:00Z", "alice/dotfiles"),
  ];

  it("matches repo:, org: and -org: case-insensitively", () => {
    expect(scopeCommits(items, { repo: "acme/API" })).toHaveLength(1);
    expect(scopeCommits(items, { org: "ACME" })).toHaveLength(2);
    expect(scopeCommits(items, { excludedOrgs: ["acme"] })).toEqual([items[2]]);
  });

  it("includes the whole `until` day", () => {
    expect(scopeCommits(items, { until: "2026-03-01" })).toEqual(
      items.slice(1)
    );
  });
});
