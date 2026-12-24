import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/wrapped/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  cacheDelete: vi.fn(),
  loadStreakSettings: vi.fn().mockResolvedValue({
    timeZone: "UTC",
    freezeDates: new Set<string>(),
  }),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn().mockResolvedValue({ id: "user-1" }),
}));

vi.mock("@/lib/streak-data", () => ({
  loadStreakSettings: mocks.loadStreakSettings,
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

vi.mock("@/lib/metrics-cache", () => ({
  cacheDelete: mocks.cacheDelete,
  isMetricsCacheBypassed: vi.fn(() => false),
  metricsCacheKey: vi.fn(() => "test-wrapped-cache-key"),
  withMetricsCache: vi.fn(
    async <T>(_options: unknown, loader: () => Promise<T>): Promise<T> =>
      loader()
  ),
}));

function createRequest(path = "/api/wrapped?year=2024") {
  return new NextRequest(`https://devtrack.live${path}`);
}

function githubResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const summaryResponse = {
  data: {
    user: {
      contributionsCollection: {
        totalCommitContributions: 2,
        contributionCalendar: {
          weeks: [
            {
              contributionDays: [{ date: "2024-01-01", contributionCount: 2 }],
            },
          ],
        },
        commitContributionsByRepository: [
          {
            contributions: { totalCount: 2 },
            repository: {
              nameWithOwner: "alice/demo",
              isPrivate: false,
              languages: {
                edges: [{ size: 100, node: { name: "TypeScript" } }],
              },
            },
          },
        ],
      },
    },
    merged: { issueCount: 1 },
  },
};

describe("/api/wrapped route", () => {
  it("rejects invalid streak settings before fetching contributions", async () => {
    mocks.loadStreakSettings.mockResolvedValueOnce(null);
    const response = await GET(createRequest("/api/wrapped?timezone=invalid"));
    expect(response.status).toBe(400);
    expect(mocks.loadStreakSettings).toHaveBeenCalledWith("user-1", "invalid");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-12345",
      githubLogin: "alice",
      accessToken: "gho_mock_token",
    });

    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/graphql")) {
        return githubResponse(summaryResponse);
      }

      return githubResponse({ total_count: 0, items: [] });
    });
  });

  it("returns 401 when there is no authenticated session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const response = await GET(createRequest());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 502 when the GitHub GraphQL request fails", async () => {
    mocks.githubRequest.mockRejectedValue(
      new Error("GitHub API temporarily unavailable")
    );

    const response = await GET(createRequest());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "GitHub API error",
    });
  });

  it("returns 429 when GitHub rate limiting is encountered", async () => {
    const resetEpoch = Math.floor(Date.now() / 1000) + 45;

    const rateLimitError = new GitHubRateLimitError(
      {
        code: "GITHUB_RATE_LIMITED",
        message: "GitHub API rate limit reached. Please try again later.",
        resetAt: new Date(resetEpoch * 1000).toISOString(),
        resetAtEpoch: resetEpoch,
      },
      45
    );

    mocks.githubRequest.mockRejectedValue(rateLimitError);

    const response = await GET(createRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("45");

    expect(await response.json()).toMatchObject({
      error: "GITHUB_RATE_LIMITED",
      rateLimit: {
        resetAtEpoch: resetEpoch,
      },
    });
  });

  it("returns wrapped statistics with the expected response shape", async () => {
    const response = await GET(createRequest());

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body).toMatchObject({
      year: 2024,
      username: "alice",
      totalCommits: 2,
      activeDays: 1,
      prsMerged: 1,
      mostContributedRepo: {
        name: "alice/demo",
        commits: 2,
      },
      topLanguages: [
        {
          name: "TypeScript",
          bytes: 100,
          percentage: 100,
        },
      ],
      partial: false,
    });

    expect(body).toHaveProperty("longestStreak");
    expect(body).toHaveProperty("mostProductiveMonth");
    expect(body).toHaveProperty("peakCodingHour");
    expect(body).toHaveProperty("personality");
    expect(body).toHaveProperty("generatedAt");
    // Series behind the story slides: 2 contributions on Monday 1 January 2024.
    expect(body.monthlyContributions).toEqual([
      2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(body.weekdayContributions).toEqual([0, 2, 0, 0, 0, 0, 0]);
    expect(body.hourCounts).toHaveLength(24);
    expect(body.dailyLevels).toHaveLength(366);
    expect(body.dailyLevels).toMatch(/^40+$/);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    const graphqlCall = mocks.githubRequest.mock.calls.find(([url]) =>
      String(url).includes("/graphql")
    )!;
    expect(JSON.parse(graphqlCall[1].body).query).toContain(
      "totalPullRequestContributions"
    );
  });

  it("reports the peak coding hour on the author's clock", async () => {
    // Afternoon commits from a developer in California. In UTC these land at
    // 22:xx and 23:xx, which used to make them a "Night Architect".
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/graphql")) {
        return githubResponse(summaryResponse);
      }

      return githubResponse({
        total_count: 3,
        incomplete_results: false,
        items: [
          "2024-01-01T14:31:54.000-08:00",
          "2024-01-01T15:05:12.000-08:00",
          "2024-01-01T14:02:40.000-08:00",
        ].map((date) => ({ commit: { author: { date } } })),
      });
    });

    const response = await GET(createRequest());

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.peakCodingHour).toEqual({
      hour: 14,
      label: "2pm",
      commits: 2,
    });
    expect(body.partial).toBe(false);
    expect(body.sampledMetrics).toBeUndefined();
    expect(body.personality.id).not.toBe("night_architect");
  });
  it("ranks languages by the user's commits, not by repository size", async () => {
    // One commit to a 4.7 MB TypeScript repository and 50 to a 20 KB Python
    // one. Summing bytes put TypeScript on top at 92.6%.
    const repo = (
      name: string,
      commits: number,
      edges: Array<[string, number]>
    ) => ({
      contributions: { totalCount: commits },
      repository: {
        nameWithOwner: name,
        isPrivate: false,
        languages: {
          edges: edges.map(([lang, size]) => ({ size, node: { name: lang } })),
        },
      },
    });
    const collection = summaryResponse.data.user.contributionsCollection;
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/graphql")) {
        return githubResponse({
          data: {
            ...summaryResponse.data,
            user: {
              contributionsCollection: {
                ...collection,
                commitContributionsByRepository: [
                  repo("alice/budget-bot", 50, [["Python", 20_000]]),
                  repo("Priyanshu-byte-coder/devtrack", 1, [
                    ["TypeScript", 4_705_089],
                    ["JavaScript", 197_391],
                    ["PLpgSQL", 96_616],
                    ["CSS", 59_845],
                    ["Dockerfile", 2_926],
                  ]),
                ],
              },
            },
          },
        });
      }
      return githubResponse({ total_count: 0, items: [] });
    });

    const response = await GET(createRequest());
    const body = await response.json();

    expect(body.topLanguages).toEqual([
      { name: "Python", bytes: 20_000, percentage: 98 },
      { name: "TypeScript", bytes: 4_705_089, percentage: 1.8 },
      { name: "JavaScript", bytes: 197_391, percentage: 0.1 },
    ]);
    // PLpgSQL and CSS would be 4th and 5th but round to 0%, so they stay off.
  });

  it("returns up to five languages for the story", async () => {
    const collection = summaryResponse.data.user.contributionsCollection;
    const langs = ["Go", "Rust", "Python", "TypeScript", "Ruby", "Lua"];
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/graphql")) {
        return githubResponse({
          data: {
            ...summaryResponse.data,
            user: {
              contributionsCollection: {
                ...collection,
                commitContributionsByRepository: langs.map((lang, index) => ({
                  contributions: { totalCount: 60 - index * 10 },
                  repository: {
                    nameWithOwner: `alice/${lang.toLowerCase()}`,
                    isPrivate: false,
                    languages: {
                      edges: [{ size: 1_000, node: { name: lang } }],
                    },
                  },
                })),
              },
            },
          },
        });
      }
      return githubResponse({ total_count: 0, items: [] });
    });

    const body = await (await GET(createRequest())).json();

    expect(body.topLanguages.map((l: { name: string }) => l.name)).toEqual(
      langs.slice(0, 5)
    );
  });

  it("marks past years partial and identifies sampled repo metrics when >10 repositories exist", async () => {
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/graphql")) {
        return githubResponse({
          data: {
            user: {
              contributionsCollection: {
                ...summaryResponse.data.user.contributionsCollection,
                totalRepositoriesWithContributedCommits: 15,
              },
            },
            merged: summaryResponse.data.merged,
          },
        });
      }
      return githubResponse({ total_count: 0, items: [] });
    });

    const response = await GET(createRequest("/api/wrapped?year=2024"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.partial).toBe(true);
    expect(body.sampledMetrics).toEqual([
      "topLanguages",
      "mostContributedRepo",
    ]);
    expect(body.partialReason).toContain("topLanguages");
  });

  it.each([
    { reason: "paginated", total_count: 250, incomplete_results: false },
    { reason: "incomplete", total_count: 1, incomplete_results: true },
  ])(
    "marks the peak coding hour as sampled for a $reason search",
    async (search) => {
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url.includes("/graphql")) {
          return githubResponse(summaryResponse);
        }
        return githubResponse({
          total_count: search.total_count,
          incomplete_results: search.incomplete_results,
          items: [{ commit: { author: { date: "2024-01-01T14:31:54.000Z" } } }],
        });
      });

      const response = await GET(createRequest());
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.peakCodingHour).toEqual({
        hour: 14,
        label: "2pm",
        commits: 1,
      });
      expect(body.partial).toBe(true);
      expect(body.sampledMetrics).toEqual(["peakCodingHour"]);
      expect(body.partialReason).toContain("peakCodingHour");
    }
  );

  it("decides Silent Architect from PRs opened, not PRs merged", async () => {
    // 600 commits over 100 days, 40 PRs opened and only 3 of them merged.
    const days = Array.from({ length: 100 }, (_, i) => ({
      date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
      contributionCount: 6,
    }));
    const busyYear = {
      data: {
        ...summaryResponse.data,
        user: {
          contributionsCollection: {
            ...summaryResponse.data.user.contributionsCollection,
            totalCommitContributions: 600,
            totalPullRequestContributions: 40,
            contributionCalendar: { weeks: [{ contributionDays: days }] },
          },
        },
        merged: { issueCount: 3 },
      },
    };
    mocks.githubRequest.mockImplementation(async (url: string) =>
      url.includes("/graphql")
        ? githubResponse(busyYear)
        : githubResponse({ total_count: 0, items: [] })
    );

    const body = await (await GET(createRequest())).json();

    expect(body.prsMerged).toBe(3);
    expect(body.personality.id).not.toBe("silent_architect");
  });

  it.each(["/api/wrapped", "/api/wrapped?year=", "/api/wrapped?year=%20%20"])(
    "defaults to the current year when year query param is omitted or blank (%s)",
    async (path) => {
      const response = await GET(createRequest(path));

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.year).toBe(new Date().getFullYear());
    }
  );
});

describe("/api/wrapped failed coding clock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-12345",
      githubLogin: "alice",
      accessToken: "gho_mock_token",
    });
  });

  it.each([
    [403, 1],
    [200, 0],
  ])(
    "after a %i from commit search, drops the cached recap %i time(s)",
    async (status, drops) => {
      mocks.githubRequest.mockImplementation(async (url: string) =>
        url.includes("/graphql")
          ? githubResponse(summaryResponse)
          : githubResponse({ total_count: 0, items: [] }, status)
      );

      const res = await GET(createRequest());

      expect(res.status).toBe(200);
      expect(mocks.cacheDelete).toHaveBeenCalledTimes(drops);
    }
  );
});
