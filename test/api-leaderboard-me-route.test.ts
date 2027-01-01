import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: null as { githubId: string } | null,
  user: null as Record<string, unknown> | null,
  error: null as unknown,
  getLeaderboardData: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => mocks.session,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: mocks.user, error: mocks.error }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: mocks.getLeaderboardData,
}));

import { GET } from "@/app/api/leaderboard/me/route";

let next = 0;
const ask = (query = "") =>
  GET(new NextRequest(`http://localhost/api/leaderboard/me${query}`));

beforeEach(() => {
  // A new player each time: the limit is per player.
  mocks.session = { githubId: String(++next) };
  mocks.user = { id: "u1", is_public: true, leaderboard_opt_in: true };
  mocks.error = null;
  mocks.getLeaderboardData.mockReset().mockResolvedValue({
    leaders: { streak: [], commits: [{ id: "u1" }], prs: [] },
  });
});

describe("GET /api/leaderboard/me", () => {
  it("needs a session and is never cached", async () => {
    mocks.session = null;
    const res = await ask();
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
  });

  it("says ready when the player is on the asked board", async () => {
    const res = await ask("?board=month");
    expect(await res.json()).toEqual({ state: "ready" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getLeaderboardData).toHaveBeenCalledWith(false, {
      period: "month",
    });
  });

  it("reads the all-time board by default and for an unknown name", async () => {
    await ask("?board=nope");
    expect(mocks.getLeaderboardData).toHaveBeenCalledWith(false, {
      period: "all",
    });
  });

  it("says pending while the player isn't on it, or there is no board", async () => {
    mocks.user = { ...mocks.user, id: "u2" };
    expect(await (await ask()).json()).toEqual({ state: "pending" });
    mocks.getLeaderboardData.mockResolvedValue(null);
    expect(await (await ask()).json()).toEqual({ state: "pending" });
  });

  it.each([{ is_public: false }, { leaderboard_opt_in: false }])(
    "says private for %o without reading the board",
    async (change) => {
      mocks.user = { ...mocks.user, ...change };
      expect(await (await ask()).json()).toEqual({ state: "private" });
      expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
    }
  );

  it("treats a database error as pending, not private", async () => {
    mocks.user = null;
    mocks.error = { code: "57014" };
    expect(await (await ask()).json()).toEqual({ state: "pending" });
  });

  it("limits one player to 30 questions a minute", async () => {
    for (let i = 0; i < 30; i++) expect((await ask()).status).toBe(200);
    const res = await ask();
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
