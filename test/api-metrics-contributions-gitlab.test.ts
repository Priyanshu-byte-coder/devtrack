import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  fetchFn: vi.fn(),
  loadGitLabCredential: vi.fn(),
  fetchGitLabPushCounts: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/supabase-admin", () => ({ isSupabaseAdminAvailable: true }));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  mergeMetrics: vi.fn(),
}));
vi.mock("@/lib/gitlab", () => ({
  loadGitLabCredential: mocks.loadGitLabCredential,
  fetchGitLabPushCounts: mocks.fetchGitLabPushCounts,
}));
vi.stubGlobal("fetch", mocks.fetchFn);

import { GET } from "@/app/api/metrics/contributions/route";

const SESSION = {
  githubId: "gh-100",
  githubLogin: "alice",
  accessToken: "tok-alice",
};
const GITLAB_DAYS = { "2026-10-06": 3 };

// refresh=1 bypasses the metrics cache so tests don't share results.
function get(query: string) {
  return GET(
    new NextRequest(
      `http://localhost/api/metrics/contributions?refresh=1&${query}`
    )
  );
}

interface Body {
  total: number;
  data: Record<string, number>;
  sources?: {
    github: Record<string, number>;
    gitlab?: Record<string, number>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getServerSession.mockResolvedValue(SESSION);
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  mocks.supabaseFrom.mockImplementation(() => {
    const chain = {
      eq: () => chain,
      single: vi
        .fn()
        .mockResolvedValue({ data: { organizations_config: {} }, error: null }),
    };
    return { select: () => chain };
  });
  mocks.fetchFn.mockResolvedValue({
    ok: true,
    json: async () => ({
      total_count: 1,
      items: [
        {
          sha: "c1",
          html_url: "https://github.com/alice/app/commit/c1",
          commit: { author: { date: "2026-10-05T12:00:00Z" }, message: "c1" },
          repository: { full_name: "alice/app" },
        },
      ],
    }),
  });
  mocks.loadGitLabCredential.mockResolvedValue({
    token: "glpat-good",
    gitlabUserId: 42,
  });
  mocks.fetchGitLabPushCounts.mockResolvedValue(GITLAB_DAYS);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/metrics/contributions?gitlab=1", () => {
  it("adds GitLab pushes as sources.gitlab and keeps data and total GitHub-only", async () => {
    const res = await get(
      "gitlab=1&from=2026-10-01&to=2026-10-10&timezone=Asia/Kolkata"
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.data).toEqual({ "2026-10-05": 1 });
    expect(body.total).toBe(1);
    expect(body.sources).toEqual({
      github: { "2026-10-05": 1 },
      gitlab: GITLAB_DAYS,
    });
    expect(mocks.loadGitLabCredential).toHaveBeenCalledWith("user-1");
    expect(mocks.fetchGitLabPushCounts).toHaveBeenCalledWith("glpat-good", {
      since: "2026-10-01",
      until: "2026-10-10",
      timeZone: "Asia/Kolkata",
    });
  });

  it("uses the last `days` local days for a rolling range", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-31T20:00:00Z"));

    await get("gitlab=1&days=30&timezone=Asia/Kolkata");

    // 20:00 UTC on Oct 31 is Nov 1 in Kolkata.
    expect(mocks.fetchGitLabPushCounts).toHaveBeenCalledWith("glpat-good", {
      since: "2026-10-02",
      until: undefined,
      timeZone: "Asia/Kolkata",
    });
  });

  it("adds GitLab for the user's own account view", async () => {
    const res = await get(
      "gitlab=1&accountId=gh-100&from=2026-10-01&to=2026-10-10&timezone=UTC"
    );

    const body = (await res.json()) as Body;
    expect(body.sources?.gitlab).toEqual(GITLAB_DAYS);
    expect(mocks.loadGitLabCredential).toHaveBeenCalledWith("user-1");
  });

  it("skips GitLab unless the caller asks for it", async () => {
    const res = await get("from=2026-10-01&to=2026-10-10&timezone=UTC");

    const body = (await res.json()) as Body;
    expect(body.sources).toBeUndefined();
    expect(mocks.loadGitLabCredential).not.toHaveBeenCalled();
  });

  it.each([
    ["a repository", "repo=alice/app"],
    ["another developer", "username=bob"],
    ["an organization", "accountId=org:gh-100:acme"],
  ])("skips GitLab for %s", async (_label, filter) => {
    const res = await get(
      `gitlab=1&${filter}&from=2026-10-01&to=2026-10-10&timezone=UTC`
    );

    expect(res.status).toBe(200);
    expect(((await res.json()) as Body).sources).toBeUndefined();
    expect(mocks.loadGitLabCredential).not.toHaveBeenCalled();
  });

  it("returns the GitHub result when no GitLab account is connected", async () => {
    mocks.loadGitLabCredential.mockResolvedValue(null);

    const res = await get(
      "gitlab=1&from=2026-10-01&to=2026-10-10&timezone=UTC"
    );

    const body = (await res.json()) as Body;
    expect(body.sources).toBeUndefined();
    expect(body.data).toEqual({ "2026-10-05": 1 });
    expect(mocks.fetchGitLabPushCounts).not.toHaveBeenCalled();
  });

  it("returns the GitHub result when GitLab fails", async () => {
    mocks.fetchGitLabPushCounts.mockRejectedValue(
      new Error("GitLab events request failed (401)")
    );

    const res = await get(
      "gitlab=1&from=2026-10-01&to=2026-10-10&timezone=UTC"
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.sources).toBeUndefined();
    expect(body.data).toEqual({ "2026-10-05": 1 });
  });
});
