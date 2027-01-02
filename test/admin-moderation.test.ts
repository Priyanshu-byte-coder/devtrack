/** What hiding and restoring does to saved boards, caches and CDN copies. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPlayer: vi.fn(),
  moderate: vi.fn(),
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
  cacheDelete: vi.fn(),
  revalidateTag: vi.fn(),
  after: [] as Array<() => unknown>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => mocks.after.push(fn),
}));
vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/admin/data", () => ({
  getPlayer: mocks.getPlayer,
  moderate: mocks.moderate,
}));
vi.mock("@/lib/admin/require-admin", () => ({
  withAdmin: (handler: (admin: object) => Promise<Response>) =>
    handler({ githubId: "7", login: "boss" }),
}));
vi.mock("@/lib/metrics-cache", () => ({ cacheDelete: mocks.cacheDelete }));
vi.mock("@/lib/leaderboard", () => ({
  clearLeaderboardCache: mocks.clearLeaderboardCache,
  addPlayerToBoards: mocks.addPlayerToBoards,
}));

import { moderationRoute } from "@/lib/admin/moderate";

const send = (action: "hide" | "restore") =>
  moderationRoute(action)(
    new Request("http://localhost/", {
      method: "POST",
      body: JSON.stringify({ reason: "Automated commits" }),
    }),
    { params: Promise.resolve({ id: "user-1" }) }
  );
const purged = () =>
  mocks.revalidateTag.mock.calls.map(([tag, options]) => {
    expect(options).toEqual({ expire: 0 });
    return tag;
  });
const EVERY_TAG = ["leaderboard-places", "public-profile:ann", "board-pages"];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ADMIN_GITHUB_IDS", "7,8");
  mocks.after.length = 0;
  mocks.getPlayer.mockResolvedValue({ github_id: "55" });
  mocks.clearLeaderboardCache.mockResolvedValue(undefined);
  mocks.addPlayerToBoards.mockResolvedValue(undefined);
  mocks.moderate.mockResolvedValue({ changed: true, login: "Ann" });
});

describe("hiding", () => {
  it("takes the player off everything visitors can see", async () => {
    expect((await send("hide")).status).toBe(200);
    expect(mocks.cacheDelete).toHaveBeenCalledWith("settings:user-1");
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledExactlyOnceWith({
      remove: ["Ann"],
      removeIds: ["user-1"],
    });
    expect(purged()).toEqual(EVERY_TAG);
    expect(mocks.after).toHaveLength(0);
  });

  it("clears the rest when one cache can't be cleared", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.clearLeaderboardCache.mockRejectedValue(new Error("Redis down"));
    expect((await send("hide")).status).toBe(200);
    expect(purged()).toEqual(EVERY_TAG);
  });

  it.each(["7", "8"])("is refused for an admin: %s", async (github_id) => {
    mocks.getPlayer.mockResolvedValue({ github_id });
    expect((await send("hide")).status).toBe(403);
    expect(mocks.moderate).not.toHaveBeenCalled();
  });
});

describe("restoring", () => {
  it("puts a player who had opted in back, then refreshes the pages", async () => {
    mocks.moderate.mockResolvedValue({
      changed: true,
      login: "Ann",
      listed: true,
      is_sponsor: true,
      timezone: "Asia/Kolkata",
    });
    expect(await (await send("restore")).json()).toEqual({ listed: true });
    const [options = {}] = mocks.clearLeaderboardCache.mock.calls[0];
    expect(options.remove ?? []).toEqual([]);
    expect(options.removeIds ?? []).toEqual([]);
    expect(purged()).toEqual(EVERY_TAG);

    mocks.revalidateTag.mockClear();
    mocks.addPlayerToBoards.mockImplementation(async () => {
      // Pages rendered before this would be cached without the player.
      expect(mocks.revalidateTag).not.toHaveBeenCalled();
    });
    for (const fn of mocks.after) await fn();
    expect(mocks.addPlayerToBoards).toHaveBeenCalledExactlyOnceWith({
      id: "user-1",
      github_login: "Ann",
      is_sponsor: true,
      timezone: "Asia/Kolkata",
    });
    expect(purged()).toEqual(["public-profile:ann", "board-pages"]);
  });

  it("keeps a player who had opted out off the boards", async () => {
    mocks.moderate.mockResolvedValue({
      changed: true,
      login: "Ann",
      listed: false,
    });
    expect(await (await send("restore")).json()).toEqual({ listed: false });
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledExactlyOnceWith({
      remove: ["Ann"],
      removeIds: ["user-1"],
    });
    expect(mocks.after).toHaveLength(0);
  });

  it("works for a player who became an admin, but not for yourself", async () => {
    mocks.getPlayer.mockResolvedValue({ github_id: "8" });
    expect((await send("restore")).status).toBe(200);
    mocks.moderate.mockClear();
    mocks.getPlayer.mockResolvedValue({ github_id: "7" });
    expect((await send("restore")).status).toBe(403);
    expect(mocks.moderate).not.toHaveBeenCalled();
  });
});
