/**
 * The weekly digest skips members the weekly board shows did nothing this
 * week (no commits, no pull requests, no active days). Those emails only said
 * "0 commits", and they used up the daily send limit that active members need.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  fetchGlobal: vi.fn(),
  savedLeaderboard: vi.fn(),
}));

vi.mock("@/lib/leaderboard", () => ({
  savedLeaderboard: mocks.savedLeaderboard,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));

vi.stubGlobal("fetch", mocks.fetchGlobal);

type Week = { commits: number; prs: number; activeDays?: number };

function stubBoard(rows: Record<string, Week>) {
  const commits = Object.entries(rows).map(([id, week]) => ({
    id,
    username: id,
    streak: 0,
    score: week.commits + week.prs * 3,
    scoreV2: 100,
    tier: "bronze" as const,
    ...week,
  }));
  mocks.savedLeaderboard.mockResolvedValue({
    generatedAt: new Date().toISOString(),
    leaders: { streak: commits, commits, prs: commits },
  });
}

function stubUsers(ids: string[]) {
  const query = supabaseQueryStub({
    data: ids.map((id) => ({
      id,
      github_login: id,
      email: `${id}@example.com`,
    })),
    error: null,
  });
  mocks.supabaseFrom.mockReturnValue(query);
  return query;
}

/** Run the cron; return the JSON response and who got an email. */
async function runDigest() {
  const { GET } = await import("@/app/api/cron/weekly-digest/route");
  const res = await GET(
    new Request("http://localhost/api/cron/weekly-digest", {
      headers: { authorization: "Bearer secret" },
    })
  );
  const sentTo = mocks.fetchGlobal.mock.calls.map(([, init]) =>
    String(JSON.parse(init.body as string).to).replace("@example.com", "")
  );
  return { body: await res.json(), sentTo };
}

describe("weekly digest skips inactive weeks", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret");
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    vi.stubEnv("RESEND_API_KEY", "resend-key");
    vi.stubEnv("GITHUB_TOKEN", "");
    mocks.fetchGlobal.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends nothing to a member with no commits, PRs or active days", async () => {
    stubBoard({
      idle: { commits: 0, prs: 0, activeDays: 0 },
      busy: { commits: 4, prs: 0, activeDays: 2 },
    });
    stubUsers(["idle", "busy"]);

    const { body, sentTo } = await runDigest();

    expect(sentTo).toEqual(["busy"]);
    expect(body.emailsSent).toBe(1);
    expect(body.skippedInactive).toBe(1);
  });

  it("does not claim an inactive member, so they can still get one later in the week", async () => {
    // The claim is the write that moves last_digest_sent_at. Without it the
    // member stays due, and a skipped member never counts against the limit.
    stubBoard({ idle: { commits: 0, prs: 0, activeDays: 0 } });
    const query = stubUsers(["idle"]);

    const { sentTo } = await runDigest();

    expect(sentTo).toEqual([]);
    expect(query.update).not.toHaveBeenCalled();
  });

  it.each([
    ["a pull request", { commits: 0, prs: 1, activeDays: 0 }],
    ["a commit", { commits: 1, prs: 0, activeDays: 0 }],
    ["an active day without commits", { commits: 0, prs: 0, activeDays: 1 }],
  ])("still emails a member with %s", async (_label, week) => {
    stubBoard({ dev: week });
    stubUsers(["dev"]);

    const { body, sentTo } = await runDigest();

    expect(sentTo).toEqual(["dev"]);
    expect(body.skippedInactive).toBe(0);
  });

  it("emails a member missing from the board, whose week is unknown", async () => {
    stubBoard({ on: { commits: 3, prs: 0, activeDays: 1 } });
    stubUsers(["on", "ghost"]);

    const { sentTo } = await runDigest();

    expect(sentTo.sort()).toEqual(["ghost", "on"]);
  });

  it("emails everyone when the board can't be read", async () => {
    mocks.savedLeaderboard.mockResolvedValue(null);
    stubUsers(["a", "b"]);

    const { body, sentTo } = await runDigest();

    expect(sentTo.sort()).toEqual(["a", "b"]);
    expect(body.skippedInactive).toBe(0);
  });
});
