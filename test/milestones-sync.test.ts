import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  loadStreakSettings: vi.fn(),
  fetchStreakDays: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/streak-data", () => ({
  loadStreakSettings: mocks.loadStreakSettings,
  fetchStreakDays: mocks.fetchStreakDays,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));

import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { syncMilestonesForUser } from "@/lib/milestones-sync";

function milestone(overrides: Record<string, unknown> = {}) {
  return {
    id: "ms-1",
    category: "commits",
    target_value: 100,
    current_value: 0,
    auto_sync: true,
    ...overrides,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers = new Headers()
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

function rateLimitResponse(): Response {
  return jsonResponse(
    { message: "rate limit" },
    429,
    new Headers({ "retry-after": "60", "x-ratelimit-remaining": "0" })
  );
}

function commitResponse(totalCount: number, incomplete = false): Response {
  return jsonResponse({
    total_count: totalCount,
    incomplete_results: incomplete,
  });
}

function projectsResponse(owned: unknown, contributed: unknown): Response {
  return jsonResponse({
    data: {
      user: {
        repositories: { totalCount: owned },
        repositoriesContributedTo: { totalCount: contributed },
      },
    },
  });
}

function activeDates(dates: string[], complete = true) {
  return Object.assign(new Set(dates), { complete });
}

function setupSupabase({
  milestones: rows = [] as ReturnType<typeof milestone>[],
  selectError = null as unknown,
  updateError = null as unknown,
} = {}) {
  let activeId: string | null = null;
  const updateSelect = vi
    .fn()
    .mockImplementation(async () =>
      updateError
        ? { data: null, error: updateError }
        : { data: [{ id: activeId }], error: null }
    );
  const updateEqUser = vi.fn().mockReturnValue({ select: updateSelect });
  const updateEqId = vi
    .fn()
    .mockImplementation((column: string, value: string) => {
      if (column === "id") activeId = value;
      return { eq: updateEqUser };
    });
  const updateFn = vi.fn().mockReturnValue({ eq: updateEqId });

  const selectIn = vi
    .fn()
    .mockResolvedValue({ data: rows, error: selectError });
  const selectEqAutoSync = vi.fn().mockReturnValue({ in: selectIn });
  const selectEqUser = vi.fn().mockReturnValue({ eq: selectEqAutoSync });
  const selectFn = vi.fn().mockReturnValue({ eq: selectEqUser });

  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "milestones" ? { select: selectFn, update: updateFn } : {}
  );

  return {
    selectFn,
    selectEqUser,
    selectEqAutoSync,
    selectIn,
    updateFn,
    updateEqId,
    updateEqUser,
    updateSelect,
  };
}

function mockGitHub({
  commits = commitResponse(12),
  projects = projectsResponse(3, 4),
}: {
  commits?: Response;
  projects?: Response;
} = {}) {
  mocks.githubRequest.mockImplementation((input: string) => {
    if (input.startsWith("https://api.github.com/search/commits"))
      return Promise.resolve(commits);
    if (input === "https://api.github.com/graphql")
      return Promise.resolve(projects);
    throw new Error(`Unexpected GitHub request: ${input}`);
  });
}

describe("syncMilestonesForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGitHub();
    mocks.loadStreakSettings.mockResolvedValue({
      freezeDates: new Set<string>(),
      timeZone: "UTC",
    });
    mocks.fetchStreakDays.mockResolvedValue(activeDates(["2026-01-01"]));
  });

  it("returns an empty result without calling GitHub when no milestones are opted in", async () => {
    const db = setupSupabase({ milestones: [] });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({ updated: 0, skipped: 0, skippedReasons: {} });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(db.selectFn).toHaveBeenCalledWith(
      "id, category, target_value, current_value, auto_sync"
    );
    expect(db.selectEqUser).toHaveBeenCalledWith("user_id", "user-1");
    expect(db.selectEqAutoSync).toHaveBeenCalledWith("auto_sync", true);
    expect(db.selectIn).toHaveBeenCalledWith("category", [
      "commits",
      "streak",
      "projects",
    ]);
  });

  it("syncs 365-day commits, clamps at target_value and stamps last_synced_at", async () => {
    mockGitHub({ commits: commitResponse(150) });
    const db = setupSupabase({
      milestones: [milestone({ id: "ms-commits", target_value: 100 })],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({ updated: 1, skipped: 0, skippedReasons: {} });
    const [url] = mocks.githubRequest.mock.calls[0];
    const query = decodeURIComponent(url);
    expect(query).toContain("author-date:");
    expect(query).toContain("per_page=1");
    const [range] = /author-date:([^&]+)/.exec(query)!.slice(1);
    const [start, end] = range.split("..").map(Date.parse);
    expect(end - start).toBe(365 * 86_400_000);
    expect(db.updateFn).toHaveBeenCalledWith({
      current_value: 100,
      last_synced_at: expect.any(String),
    });
    expect(db.updateEqId).toHaveBeenCalledWith("id", "ms-commits");
    expect(db.updateEqUser).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("never lowers current_value when a rolling window drops below saved progress", async () => {
    mockGitHub({
      commits: commitResponse(10),
      projects: projectsResponse(1, 1),
    });
    mocks.fetchStreakDays.mockResolvedValue(activeDates(["2026-01-01"]));
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-commits", current_value: 80, target_value: 100 }),
        milestone({
          id: "ms-streak",
          category: "streak",
          current_value: 20,
          target_value: 30,
        }),
        milestone({
          id: "ms-projects",
          category: "projects",
          current_value: 7,
          target_value: 10,
        }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({ updated: 3, skipped: 0, skippedReasons: {} });
    expect(
      db.updateFn.mock.calls.map(([payload]) => payload.current_value)
    ).toEqual([80, 20, 7]);
    for (const [payload] of db.updateFn.mock.calls) {
      expect(payload.last_synced_at).toEqual(expect.any(String));
    }
  });

  it("uses the longest streak, user timezone and freeze days", async () => {
    mocks.loadStreakSettings.mockResolvedValue({
      freezeDates: new Set(["2026-01-03"]),
      timeZone: "Asia/Kolkata",
    });
    mocks.fetchStreakDays.mockResolvedValue(
      activeDates(["2026-01-01", "2026-01-02", "2026-01-04"])
    );
    const db = setupSupabase({
      milestones: [
        milestone({
          id: "ms-streak",
          category: "streak",
          target_value: 10,
          current_value: 0,
        }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result.updated).toBe(1);
    expect(mocks.fetchStreakDays).toHaveBeenCalledWith(
      "alice",
      "gh_token",
      { bypass: true, userId: "user-1" },
      "Asia/Kolkata"
    );
    expect(db.updateFn).toHaveBeenCalledWith({
      current_value: 4,
      last_synced_at: expect.any(String),
    });
  });

  it("skips streak milestones when contribution days are incomplete", async () => {
    mocks.fetchStreakDays.mockResolvedValue(activeDates(["2026-01-01"], false));
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-streak", category: "streak", current_value: 9 }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({
      updated: 0,
      skipped: 1,
      skippedReasons: { "ms-streak": "GitHub streak days incomplete" },
    });
    expect(db.updateFn).not.toHaveBeenCalled();
  });

  it("counts owned and contributed repositories without double counting owned repos", async () => {
    const db = setupSupabase({
      milestones: [
        milestone({
          id: "ms-projects",
          category: "projects",
          target_value: 10,
          current_value: 0,
        }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result.updated).toBe(1);
    const [, init] = mocks.githubRequest.mock.calls[0];
    expect(init.body).toContain(
      "repositories(ownerAffiliations: OWNER, first: 0)"
    );
    expect(init.body).toContain("includeUserRepositories: false");
    expect(init.body).toContain(
      "contributionTypes: [COMMIT, PULL_REQUEST, REPOSITORY]"
    );
    expect(db.updateFn).toHaveBeenCalledWith({
      current_value: 7,
      last_synced_at: expect.any(String),
    });
  });

  it("skips projects on GraphQL errors or non-integer totals", async () => {
    mockGitHub({ projects: jsonResponse({ errors: [{ message: "failed" }] }) });
    const db = setupSupabase({
      milestones: [
        milestone({
          id: "ms-projects",
          category: "projects",
          current_value: 4,
        }),
      ],
    });

    const errorsResult = await syncMilestonesForUser(
      "user-1",
      "alice",
      "gh_token"
    );
    expect(errorsResult.updated).toBe(0);
    expect(errorsResult.skippedReasons["ms-projects"]).toBe(
      "GitHub returned incomplete project counts"
    );

    mockGitHub({ projects: projectsResponse(3, null) });
    const nullResult = await syncMilestonesForUser(
      "user-1",
      "alice",
      "gh_token"
    );
    expect(nullResult.updated).toBe(0);
    expect(nullResult.skippedReasons["ms-projects"]).toBe(
      "GitHub returned incomplete project counts"
    );
    expect(db.updateFn).not.toHaveBeenCalled();
  });

  it("skips commits on incomplete_results and updates other categories", async () => {
    mockGitHub({ commits: commitResponse(0, true) });
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-commits", current_value: 5 }),
        milestone({
          id: "ms-projects",
          category: "projects",
          current_value: 0,
        }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result.updated).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.skippedReasons["ms-commits"]).toBe(
      "GitHub returned incomplete goal counts"
    );
    expect(db.updateFn).toHaveBeenCalledTimes(1);
    expect(db.updateEqId).toHaveBeenCalledWith("id", "ms-projects");
  });

  it("aborts with zero writes when GitHub reports a rate limit", async () => {
    mockGitHub({ commits: rateLimitResponse() });
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-commits", current_value: 5 }),
        milestone({
          id: "ms-projects",
          category: "projects",
          current_value: 4,
        }),
      ],
    });

    await expect(
      syncMilestonesForUser("user-1", "alice", "gh_token")
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(db.updateFn).not.toHaveBeenCalled();
  });

  it("aborts with zero writes when a later category hits a rate limit", async () => {
    mockGitHub({
      projects: jsonResponse({
        errors: [{ type: "RATE_LIMITED", message: "slow down" }],
      }),
    });
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-commits", current_value: 5 }),
        milestone({
          id: "ms-projects",
          category: "projects",
          current_value: 4,
        }),
      ],
    });

    await expect(
      syncMilestonesForUser("user-1", "alice", "gh_token")
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(db.updateFn).not.toHaveBeenCalled();
  });

  it("shares one GitHub fetch across multiple milestones of the same category", async () => {
    mockGitHub({ commits: commitResponse(30) });
    const db = setupSupabase({
      milestones: [
        milestone({ id: "ms-1", target_value: 100 }),
        milestone({ id: "ms-2", target_value: 50 }),
      ],
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({ updated: 2, skipped: 0, skippedReasons: {} });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
    expect(db.updateFn).toHaveBeenCalledTimes(2);
  });

  it("reports a failed update as skipped", async () => {
    const db = setupSupabase({
      milestones: [milestone({ id: "ms-commits" })],
      updateError: { message: "Database update error" },
    });

    const result = await syncMilestonesForUser("user-1", "alice", "gh_token");

    expect(result).toEqual({
      updated: 0,
      skipped: 1,
      skippedReasons: { "ms-commits": "Failed to update milestone" },
    });
  });
});
