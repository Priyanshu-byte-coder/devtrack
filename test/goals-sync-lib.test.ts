import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: {
    from: vi.fn(),
  },
  githubRequest: vi.fn(),
  throwIfGitHubRateLimited: vi.fn(),
  dispatchToAllWebhooks: vi.fn().mockResolvedValue(undefined),
}));

// after() needs a request scope; here its task just runs straight away.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/github-rate-limit", () => ({
  throwIfGitHubRateLimited: mocks.throwIfGitHubRateLimited,
}));
vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));

import { GoalDatabaseError, syncGoalsForUser } from "@/lib/goals-sync";

type GoalRecord = {
  id: string;
  unit: string;
  repo: string | null;
  period_start: string | null;
  recurrence: "none" | "weekly" | "monthly" | string;
  created_at: string | null;
  target?: number;
  current?: number;
  title?: string;
};

function createMockSupabaseChain({
  goals = [] as GoalRecord[],
  fetchError = null as Error | { message: string } | null,
  updateError = null as Error | { message: string } | null,
} = {}) {
  const updatePayloads: Array<{
    payload: Record<string, unknown>;
    id?: string;
    userId?: string;
  }> = [];

  const updateOr = vi.fn().mockReturnThis();
  const updateEqUserId = vi
    .fn()
    .mockImplementation((_column: string, val: string) => {
      const current = updatePayloads[updatePayloads.length - 1];
      if (current) current.userId = val;
      return {
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(),
        or: updateOr,
        select: vi.fn().mockResolvedValue({
          data: updateError ? null : [{ id: current?.id }],
          error: updateError,
        }),
        then: (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown
        ) =>
          Promise.resolve({ data: null, error: updateError }).then(
            resolve,
            reject
          ),
      };
    });

  const updateEqId = vi
    .fn()
    .mockImplementation((_column: string, val: string) => {
      const current = updatePayloads[updatePayloads.length - 1];
      if (current) current.id = val;
      return { eq: updateEqUserId };
    });

  const updateFn = vi
    .fn()
    .mockImplementation((payload: Record<string, unknown>) => {
      updatePayloads.push({ payload });
      return { eq: updateEqId };
    });

  const selectChain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({
      data: fetchError ? null : goals,
      error: fetchError,
    }),
    update: updateFn,
  };

  mocks.supabaseAdmin.from.mockImplementation((table: string) => {
    if (table === "goals") {
      return selectChain;
    }
    return {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      update: updateFn,
    };
  });

  return { selectChain, updateFn, updateEqId, updateEqUserId, updateOr, updatePayloads };
}

function mockGitHubSearchResponse(
  totalCount: number,
  incompleteResults = false
) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: vi.fn().mockResolvedValue({
      total_count: totalCount,
      incomplete_results: incompleteResults,
    }),
  };
}

function mockGitHubGraphQLReviewResponse({
  totalPullRequestReviewContributions = 0,
  byRepo = [] as Array<{ nameWithOwner: string; totalCount: number }>,
  errors,
}: {
  totalPullRequestReviewContributions?: number;
  byRepo?: Array<{ nameWithOwner: string; totalCount: number }>;
  errors?: unknown[];
}) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: vi.fn().mockResolvedValue({
      ...(errors ? { errors } : {}),
      data: {
        user: {
          contributionsCollection: {
            totalPullRequestReviewContributions,
            pullRequestReviewContributionsByRepository: byRepo.map((r) => ({
              repository: { nameWithOwner: r.nameWithOwner },
              contributions: { totalCount: r.totalCount },
            })),
          },
        },
      },
    }),
  };
}

describe("syncGoalsForUser — src/lib/goals-sync.ts", () => {
  const userId = "user-uuid-123";
  const login = "octocat";
  const token = "gho_secret_token";

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-20T12:00:00.000Z")); // Wednesday
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("Goal progress calculation across all supported units", () => {
    const units = [
      {
        unit: "commits",
        endpoint: "commits",
        queryTokens: ["author:octocat", "author-date:"],
      },
      {
        unit: "prs",
        endpoint: "issues",
        queryTokens: ["author:octocat", "type:pr", "is:merged", "merged:"],
      },
      {
        unit: "issues_closed",
        endpoint: "issues",
        queryTokens: [
          "assignee:octocat",
          "type:issue",
          "state:closed",
          "closed:",
        ],
      },
      {
        unit: "issues_opened",
        endpoint: "issues",
        queryTokens: ["author:octocat", "type:issue", "created:"],
      },
      {
        unit: "open_source_prs",
        endpoint: "issues",
        queryTokens: [
          "author:octocat",
          "type:pr",
          "is:merged",
          "merged:",
          "-user:octocat",
        ],
      },
    ];

    for (const { unit, endpoint, queryTokens } of units) {
      it(`calculates and updates progress for unit: ${unit}`, async () => {
        const goal: GoalRecord = {
          id: `goal-${unit}-1`,
          unit,
          repo: null,
          period_start: "2026-05-18T00:00:00.000Z",
          recurrence: "weekly",
          created_at: "2026-05-01T00:00:00.000Z",
        };

        const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
        mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(14));

        const result = await syncGoalsForUser(userId, login, token);

        expect(result).toEqual({ updated: 1 });
        expect(mocks.githubRequest).toHaveBeenCalledTimes(1);

        const [requestUrl, requestOptions] = mocks.githubRequest.mock.calls[0];
        expect(requestUrl).toContain(
          `https://api.github.com/search/${endpoint}?`
        );
        const decoded = decodeURIComponent(requestUrl.replace(/\+/g, " "));
        for (const tokenStr of queryTokens) {
          expect(decoded).toContain(tokenStr);
        }
        expect(requestOptions.headers).toEqual({
          Authorization: `Bearer ${token}`,
        });

        expect(updatePayloads).toHaveLength(1);
        expect(updatePayloads[0]).toEqual({
          payload: {
            current: 14,
            last_synced_at: "2026-05-20T12:00:00.000Z",
          },
          id: goal.id,
          userId,
        });
      });
    }

    it("syncs and canonicalizes a legacy case-variant activity-derived unit", async () => {
      const goal: GoalRecord = {
        id: "goal-case-variant",
        unit: " Commits ",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };
      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(14));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
      expect(mocks.githubRequest.mock.calls[0][0]).toContain(
        "/search/commits?"
      );
      expect(updatePayloads[0].payload).toEqual({
        current: 14,
        last_synced_at: "2026-05-20T12:00:00.000Z",
        unit: "commits",
      });
    });

    it("calculates reviews goal from GraphQL review contributions in the goal period", async () => {
      const goal: GoalRecord = {
        id: "goal-reviews-1",
        unit: "reviews",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(
        mockGitHubGraphQLReviewResponse({
          totalPullRequestReviewContributions: 9,
        })
      );

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(1);

      const [requestUrl, requestOptions] = mocks.githubRequest.mock.calls[0];
      expect(requestUrl).toBe("https://api.github.com/graphql");
      const body = JSON.parse(String(requestOptions.body));
      expect(body.query).toContain("totalPullRequestReviewContributions");
      expect(body.variables).toEqual({
        login,
        from: "2026-05-18T00:00:00.000Z",
        to: "2026-05-20T12:00:00.000Z",
      });
      expect(updatePayloads[0].payload.current).toBe(9);
    });

    it("filters reviews goal by repository when goal.repo is set", async () => {
      const goal: GoalRecord = {
        id: "goal-reviews-repo",
        unit: "reviews",
        repo: "Acme/Web",
        period_start: "2026-05-01T00:00:00.000Z",
        recurrence: "monthly",
        created_at: "2026-04-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(
        mockGitHubGraphQLReviewResponse({
          totalPullRequestReviewContributions: 12,
          byRepo: [
            { nameWithOwner: "acme/web", totalCount: 4 },
            { nameWithOwner: "other/repo", totalCount: 8 },
          ],
        })
      );

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(updatePayloads[0].payload.current).toBe(4);
    });

    it("chunks review goal queries when the goal period exceeds 365 days", async () => {
      const goal: GoalRecord = {
        id: "goal-reviews-long",
        unit: "reviews",
        repo: null,
        period_start: "2025-01-01T00:00:00.000Z",
        recurrence: "none",
        created_at: "2025-01-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest
        .mockResolvedValueOnce(
          mockGitHubGraphQLReviewResponse({
            totalPullRequestReviewContributions: 10,
          })
        )
        .mockResolvedValueOnce(
          mockGitHubGraphQLReviewResponse({
            totalPullRequestReviewContributions: 5,
          })
        );

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
      expect(updatePayloads[0].payload.current).toBe(15);
    });

    it("throws when repo-scoped review contributions are truncated at 100 repositories", async () => {
      const goal: GoalRecord = {
        id: "goal-reviews-truncated",
        unit: "reviews",
        repo: "acme/missing",
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(
        mockGitHubGraphQLReviewResponse({
          totalPullRequestReviewContributions: 150,
          byRepo: Array.from({ length: 100 }, (_, i) => ({
            nameWithOwner: `other/repo-${i}`,
            totalCount: 1,
          })),
        })
      );

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "GitHub returned incomplete goal counts"
      );
    });

    it("appends valid repo qualifier when repo is provided and valid", async () => {
      const goal: GoalRecord = {
        id: "goal-repo-valid",
        unit: "commits",
        repo: "owner/cool-repo",
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(5));

      await syncGoalsForUser(userId, login, token);

      const [requestUrl] = mocks.githubRequest.mock.calls[0];
      expect(decodeURIComponent(requestUrl)).toContain("repo:owner/cool-repo");
    });

    it("ignores invalid repo qualifier according to extractValidRepoFromGoal rules", async () => {
      const goal: GoalRecord = {
        id: "goal-repo-invalid",
        unit: "commits",
        repo: "invalid-repo-name-without-owner",
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(3));

      await syncGoalsForUser(userId, login, token);

      const [requestUrl] = mocks.githubRequest.mock.calls[0];
      expect(decodeURIComponent(requestUrl)).not.toContain("repo:");
    });
  });

  describe("Recurrence and period calculation", () => {
    it("calculates weekly periodStart as UTC Monday midnight", async () => {
      // 2026-05-20 is Wednesday; Monday of that week is 2026-05-18 00:00:00 UTC
      const goal: GoalRecord = {
        id: "goal-weekly",
        unit: "commits",
        repo: null,
        period_start: null,
        recurrence: "weekly",
        created_at: "2026-01-01T00:00:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(10));

      await syncGoalsForUser(userId, login, token);

      const [url] = mocks.githubRequest.mock.calls[0];
      const decoded = decodeURIComponent(url);
      expect(decoded).toContain(
        "author-date:2026-05-18T00:00:00.000Z..2026-05-20T12:00:00.000Z"
      );
    });

    it.each([null, "2026-05-01T00:00:00+00:00"])(
      "syncs monthly goals from the first of the UTC month with stored boundary %s",
      async (periodStart) => {
        const goal: GoalRecord = {
          id: "goal-monthly",
          unit: "commits",
          repo: null,
          period_start: periodStart,
          recurrence: "monthly",
          created_at: "2026-01-01T00:00:00.000Z",
        };

        const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
        mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(25));

        const result = await syncGoalsForUser(userId, login, token);

        expect(result).toEqual({ updated: 1 });
        expect(updatePayloads[0].payload.current).toBe(25);
        const [url] = mocks.githubRequest.mock.calls[0];
        expect(decodeURIComponent(url)).toContain(
          "author-date:2026-05-01T00:00:00.000Z..2026-05-20T12:00:00.000Z"
        );
      }
    );

    it("uses period_start if recurrence is neither weekly nor monthly", async () => {
      const goal: GoalRecord = {
        id: "goal-custom",
        unit: "commits",
        repo: null,
        period_start: "2026-05-10T08:00:00.000Z",
        recurrence: "daily",
        created_at: "2026-01-01T00:00:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(4));

      await syncGoalsForUser(userId, login, token);

      const [url] = mocks.githubRequest.mock.calls[0];
      const decoded = decodeURIComponent(url);
      expect(decoded).toContain(
        "author-date:2026-05-10T08:00:00.000Z..2026-05-20T12:00:00.000Z"
      );
    });

    it("for recurrence='none', advances periodStart to created_at if created_at is later", async () => {
      const goal: GoalRecord = {
        id: "goal-none-recurrence",
        unit: "commits",
        repo: null,
        period_start: "2026-05-10T00:00:00.000Z",
        recurrence: "none",
        created_at: "2026-05-15T09:30:00.000Z",
      };

      createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(7));

      await syncGoalsForUser(userId, login, token);

      const [url] = mocks.githubRequest.mock.calls[0];
      const decoded = decodeURIComponent(url);
      expect(decoded).toContain(
        "author-date:2026-05-15T09:30:00.000Z..2026-05-20T12:00:00.000Z"
      );
    });

    it("skips recurring goals if goal.period_start is strictly before the current periodStart (unarchived rollover)", async () => {
      // Current Monday is 2026-05-18T00:00:00.000Z.
      // If goal.period_start is from previous week, e.g. 2026-05-11T00:00:00.000Z, it must be skipped.
      const unarchivedGoal: GoalRecord = {
        id: "goal-stale-rollover",
        unit: "commits",
        repo: null,
        period_start: "2026-05-11T00:00:00+00:00",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const freshGoal: GoalRecord = {
        id: "goal-current-period",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00+00:00",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({
        goals: [unarchivedGoal, freshGoal],
      });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(8));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(updatePayloads).toHaveLength(1);
      expect(updatePayloads[0].id).toBe("goal-current-period");
      expect(updatePayloads[0].payload.current).toBe(8);
    });
  });

  describe("Query deduplication and caching across multiple goals", () => {
    it("reuses the same search count for identical queries and makes only one GitHub request", async () => {
      const goal1: GoalRecord = {
        id: "goal-1",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };
      const goal2: GoalRecord = {
        id: "goal-2",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({
        goals: [goal1, goal2],
      });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(15));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 2 });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
      expect(updatePayloads).toHaveLength(2);
      expect(updatePayloads[0]).toEqual({
        payload: { current: 15, last_synced_at: "2026-05-20T12:00:00.000Z" },
        id: "goal-1",
        userId,
      });
      expect(updatePayloads[1]).toEqual({
        payload: { current: 15, last_synced_at: "2026-05-20T12:00:00.000Z" },
        id: "goal-2",
        userId,
      });
    });

    it("makes separate GitHub requests for distinct goal queries", async () => {
      const goal1: GoalRecord = {
        id: "goal-commits",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };
      const goal2: GoalRecord = {
        id: "goal-prs",
        unit: "prs",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({
        goals: [goal1, goal2],
      });
      mocks.githubRequest
        .mockResolvedValueOnce(mockGitHubSearchResponse(12))
        .mockResolvedValueOnce(mockGitHubSearchResponse(3));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 2 });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
      expect(updatePayloads[0].payload.current).toBe(12);
      expect(updatePayloads[1].payload.current).toBe(3);
    });
  });

  describe("Goal completion & target handling as implemented", () => {
    it("persists exact current count regardless of whether it is below target (e.g. 0)", async () => {
      const goal: GoalRecord = {
        id: "goal-zero",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(0));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(updatePayloads[0].payload.current).toBe(0);
    });

    it("persists exact count when target is reached or exceeded (e.g. 500)", async () => {
      const goal: GoalRecord = {
        id: "goal-exceeded",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updatePayloads } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(500));

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 1 });
      expect(updatePayloads[0].payload.current).toBe(500);
      expect(updatePayloads[0].payload.last_synced_at).toBe(
        "2026-05-20T12:00:00.000Z"
      );
    });
  });

  describe("No-goals scenario", () => {
    it("returns { updated: 0, commitCount: 0 } immediately when no goals are found", async () => {
      const { updateFn } = createMockSupabaseChain({ goals: [] });

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 0, commitCount: 0 });
      expect(mocks.githubRequest).not.toHaveBeenCalled();
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("returns { updated: 0, commitCount: 0 } when goals is null", async () => {
      mocks.supabaseAdmin.from.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue({ data: null, error: null }),
        update: vi.fn(),
      });

      const result = await syncGoalsForUser(userId, login, token);

      expect(result).toEqual({ updated: 0, commitCount: 0 });
      expect(mocks.githubRequest).not.toHaveBeenCalled();
    });
  });

  describe("GitHub API failure handling", () => {
    it("calls throwIfGitHubRateLimited and throws Error when response.ok is false", async () => {
      const goal: GoalRecord = {
        id: "goal-err",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updateFn } = createMockSupabaseChain({ goals: [goal] });
      const badResponse = {
        ok: false,
        status: 500,
        headers: new Headers(),
      };
      mocks.githubRequest.mockResolvedValueOnce(badResponse);

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "GitHub API error"
      );
      expect(mocks.throwIfGitHubRateLimited).toHaveBeenCalledWith(badResponse);
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("throws rate limit error when throwIfGitHubRateLimited throws", async () => {
      const goal: GoalRecord = {
        id: "goal-rate-limit",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updateFn } = createMockSupabaseChain({ goals: [goal] });
      const rateLimitResponse = {
        ok: false,
        status: 429,
        headers: new Headers(),
      };
      mocks.githubRequest.mockResolvedValueOnce(rateLimitResponse);
      mocks.throwIfGitHubRateLimited.mockImplementationOnce(() => {
        throw new Error(
          "GitHub API rate limit reached. Please try again after the cooldown."
        );
      });

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "GitHub API rate limit reached. Please try again after the cooldown."
      );
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("throws when GitHub returns incomplete_results: true", async () => {
      const goal: GoalRecord = {
        id: "goal-incomplete",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updateFn } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce(
        mockGitHubSearchResponse(10, true)
      );

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "GitHub returned incomplete goal counts"
      );
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("throws when GitHub returns total_count that is not a safe integer or is negative", async () => {
      const goal: GoalRecord = {
        id: "goal-unsafe-count",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updateFn } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: vi.fn().mockResolvedValue({ total_count: -1 }),
      });

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "GitHub returned incomplete goal counts"
      );
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("re-throws network/timeout exceptions from githubRequest without writing to database", async () => {
      const goal: GoalRecord = {
        id: "goal-timeout",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      const { updateFn } = createMockSupabaseChain({ goals: [goal] });
      mocks.githubRequest.mockRejectedValueOnce(new Error("Timeout aborted"));

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "Timeout aborted"
      );
      expect(updateFn).not.toHaveBeenCalled();
    });
  });

  describe("Database failure handling", () => {
    it("throws GoalDatabaseError when initial goals fetch fails", async () => {
      createMockSupabaseChain({
        fetchError: { message: "Database connection failed" },
      });

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        GoalDatabaseError
      );
      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "Failed to fetch goals"
      );
      expect(mocks.githubRequest).not.toHaveBeenCalled();
    });

    it("throws GoalDatabaseError when updating a goal fails", async () => {
      const goal: GoalRecord = {
        id: "goal-db-fail",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      createMockSupabaseChain({
        goals: [goal],
        updateError: { message: "Row lock timeout" },
      });
      mocks.githubRequest.mockResolvedValue(mockGitHubSearchResponse(10));

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        GoalDatabaseError
      );
      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        "Failed to update goals"
      );
    });

    it("aborts further updates and preserves previous progress if an update fails midway through multiple goals", async () => {
      const goal1: GoalRecord = {
        id: "goal-1",
        unit: "commits",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };
      const goal2: GoalRecord = {
        id: "goal-2",
        unit: "prs",
        repo: null,
        period_start: "2026-05-18T00:00:00.000Z",
        recurrence: "weekly",
        created_at: "2026-05-01T00:00:00.000Z",
      };

      let callCount = 0;
      mocks.supabaseAdmin.from.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue({ data: [goal1, goal2], error: null }),
        update: vi.fn().mockImplementation(() => ({
          eq: vi.fn().mockImplementation(() => ({
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            or: vi.fn().mockReturnThis(),
            select: vi.fn().mockImplementation(() => {
              callCount++;
              return Promise.resolve({
                data: null,
                error: callCount === 1 ? { message: "Failed write" } : null,
              });
            }),
          })),
        })),
      });

      mocks.githubRequest
        .mockResolvedValueOnce(mockGitHubSearchResponse(5))
        .mockResolvedValueOnce(mockGitHubSearchResponse(2));

      await expect(syncGoalsForUser(userId, login, token)).rejects.toThrow(
        GoalDatabaseError
      );
      // The second goal update is not executed after the first fails
      expect(callCount).toBe(1);
    });
  });

  it("dispatches goal.completed once when a sync first reaches the target", async () => {
    const goal: GoalRecord = {
      id: "goal-completes-on-sync",
      title: "Ship the release",
      unit: "commits",
      target: 10,
      current: 9,
      repo: null,
      period_start: "2026-05-18T00:00:00.000Z",
      recurrence: "weekly",
      created_at: "2026-05-01T00:00:00.000Z",
    };
    createMockSupabaseChain({ goals: [goal] });
    mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(10));

    await syncGoalsForUser(userId, login, token);

    expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledWith(
      userId,
      "goal.completed",
      {
        goalId: goal.id,
        title: goal.title,
        target: goal.target,
        unit: goal.unit,
        recurrence: goal.recurrence,
        completedAt: "2026-05-20T12:00:00.000Z",
      }
    );

    goal.current = 10;
    createMockSupabaseChain({ goals: [goal] });
    mocks.githubRequest.mockResolvedValueOnce(mockGitHubSearchResponse(10));
    await syncGoalsForUser(userId, login, token);

    expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledTimes(1);
  });
});

describe("syncGoalsForUser period rollover", () => {
  it("discards a count when the goal rolls over while GitHub is responding", async () => {
    mocks.dispatchToAllWebhooks.mockClear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T23:59:59Z"));
    let row = {
      id: "g",
      unit: "commits",
      repo: null,
      recurrence: "weekly",
      period_start: "2026-12-14T00:00:00+00:00",
      created_at: null,
      target: 30,
      current: 10,
    };
    let release!: (response: unknown) => void;
    let begin!: () => void;
    const started = new Promise<void>((resolve) => {
      begin = resolve;
    });
    mocks.githubRequest.mockImplementation(() => {
      begin();
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    mocks.supabaseAdmin.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: [{ ...row }], error: null }),
        }),
      }),
      update: (payload: Partial<typeof row>) => {
        const filters: [string, unknown][] = [];
        const query = {
          eq: (key: string, value: unknown) => {
            filters.push([key, value]);
            return query;
          },
          is: (key: string, value: unknown) => {
            filters.push([key, value]);
            return query;
          },
          or: () => query,
          lt: (key: string, value: unknown) => {
            filters.push([key, { lt: value }]);
            return query;
          },
          select: async () => {
            const matches = filters.every(([key, value]) => {
              if (key === "user_id") return true;
              if (
                key === "current" &&
                typeof value === "object" &&
                value !== null
              )
                return row.current < (value as { lt: number }).lt;
              return row[key as keyof typeof row] === value;
            });
            if (matches) row = { ...row, ...payload };
            return { data: matches ? [{ id: row.id }] : [], error: null };
          },
        };
        return query;
      },
    }));
    try {
      const sync = syncGoalsForUser("u", "octocat", "token");
      await started;
      vi.setSystemTime(new Date("2026-12-21T00:00:01Z"));
      row = { ...row, period_start: "2026-12-21T00:00:00+00:00", current: 0 };
      release(mockGitHubSearchResponse(42));
      expect(await sync).toEqual({ updated: 0 });
      expect(row.current).toBe(0);
      expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      mocks.dispatchToAllWebhooks.mockClear();
    }
  });
});

describe("same-period sync ordering", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("rejects an older response after a newer sync has saved", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-20T12:00:00Z"));
    let row = {
      id: "goal", unit: "commits", repo: null,
      period_start: "2026-05-18T00:00:00.000Z", recurrence: "weekly",
      created_at: null, target: 10, current: 0,
      last_synced_at: null as string | null,
    };
    mocks.supabaseAdmin.from.mockImplementation(() => {
      const read = {
        select: () => read, eq: () => read,
        limit: async () => ({ data: [{ ...row }], error: null }),
      };
      return {
        ...read,
        update: (payload: Partial<typeof row>) => {
          let cutoff: string | null = null;
          let maxCurrent = Infinity;
          const write = {
            eq: () => write, is: () => write,
            or: (filter: string) => { cutoff = filter.split("lt.")[1]; return write; },
            lt: (_: string, value: number) => { maxCurrent = value; return write; },
            select: async () => {
              if (
                (cutoff !== null && row.last_synced_at && row.last_synced_at >= cutoff) ||
                row.current >= maxCurrent
              )
                return { data: [], error: null };
              row = { ...row, ...payload };
              return { data: [{ id: row.id }], error: null };
            },
          };
          return write;
        },
      };
    });
    let release!: (value: ReturnType<typeof mockGitHubSearchResponse>) => void;
    mocks.githubRequest.mockReset()
      .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
      .mockResolvedValueOnce(mockGitHubSearchResponse(12));
    const older = syncGoalsForUser("user", "octocat", "token");
    await vi.waitFor(() => expect(mocks.githubRequest).toHaveBeenCalledTimes(1));
    vi.setSystemTime(new Date("2026-05-20T12:01:00Z"));
    expect(await syncGoalsForUser("user", "octocat", "token")).toEqual({ updated: 1 });
    release(mockGitHubSearchResponse(3));
    expect(await older).toEqual({ updated: 0 });
    expect(row.current).toBe(12);
    expect(row.last_synced_at).toBe("2026-05-20T12:01:00.000Z");
  });
});

describe("goal scope edits during sync", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { repo: "owner/new" },
    { repo: null },
    { unit: "prs" },
    { target: 30 },
    { recurrence: "monthly" },
  ])("discards a count when the scope changes to %o", async (change) => {
    let row = {
      id: "g", unit: "commits", repo: "owner/old" as string | null,
      recurrence: "none", period_start: "2026-01-01T00:00:00Z",
      created_at: "2026-01-01T00:00:00Z", target: 10, current: 0,
      last_synced_at: null as string | null,
    };
    mocks.dispatchToAllWebhooks.mockClear();
    mocks.supabaseAdmin.from.mockImplementation(() => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [{ ...row }], error: null }) }) }),
      update: (payload: Partial<typeof row>) => {
        const filters: Array<[string, unknown]> = [];
        const q = {
          eq: (key: string, value: unknown) => { filters.push([key, value]); return q; },
          is: (key: string, value: unknown) => { filters.push([key, value]); return q; },
          or: () => q, lt: () => q,
          select: async () => {
            const matches = filters.every(([key, value]) =>
              key === "user_id" || row[key as keyof typeof row] === value
            );
            if (matches) row = { ...row, ...payload };
            return { data: matches ? [{ id: row.id }] : [], error: null };
          },
        };
        return q;
      },
    }));
    let release!: (value: ReturnType<typeof mockGitHubSearchResponse>) => void;
    let started!: () => void;
    const beginning = new Promise<void>((resolve) => { started = resolve; });
    mocks.githubRequest.mockReset().mockImplementationOnce(() => {
      started();
      return new Promise((resolve) => { release = resolve; });
    });
    const sync = syncGoalsForUser("user", "octocat", "token");
    await beginning;
    row = { ...row, ...change, current: 0, last_synced_at: null };
    release(mockGitHubSearchResponse(20));
    expect(await sync).toEqual({ updated: 0 });
    expect(row.current).toBe(0);
    expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
  });
});
