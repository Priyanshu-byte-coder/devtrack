/** What hiding and restoring does to saved boards, caches and CDN copies. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubIds: vi.fn(),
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
  githubIds: mocks.githubIds,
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

import { POST as hide } from "@/app/api/admin/players/[id]/hide/route";
import { POST as restore } from "@/app/api/admin/players/[id]/restore/route";
import { POST as bulk } from "@/app/api/admin/players/bulk/route";

type Action = "hide" | "restore";

const post = (body: object) =>
  new Request("http://localhost/", {
    method: "POST",
    body: JSON.stringify({ reason: "Automated commits", ...body }),
  });
const send = (action: Action) =>
  (action === "hide" ? hide : restore)(post({}), {
    params: Promise.resolve({ id: "user-1" }),
  });
const sendAll = (action: Action, ids: string[]) => bulk(post({ action, ids }));
/** What the database answers for user-1. */
const answer = (more: object) =>
  mocks.moderate.mockResolvedValue([
    { id: "user-1", changed: true, login: "Ann", ...more },
  ]);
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
  mocks.githubIds.mockImplementation(async (ids: string[]) =>
    ids.map(() => "55")
  );
  mocks.clearLeaderboardCache.mockResolvedValue(undefined);
  mocks.addPlayerToBoards.mockResolvedValue(undefined);
  answer({});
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
    mocks.githubIds.mockResolvedValue([github_id]);
    expect((await send("hide")).status).toBe(403);
    expect(mocks.moderate).not.toHaveBeenCalled();
  });
});

describe("restoring", () => {
  it("puts a player who had opted in back, then refreshes the pages", async () => {
    answer({
      listed: true,
      is_sponsor: true,
      timezone: "Asia/Kolkata",
    });
    expect((await send("restore")).status).toBe(200);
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
    answer({ listed: false });
    expect((await send("restore")).status).toBe(200);
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledExactlyOnceWith({
      remove: ["Ann"],
      removeIds: ["user-1"],
    });
    expect(mocks.after).toHaveLength(0);
  });

  it("works for a player who became an admin, but not for yourself", async () => {
    mocks.githubIds.mockResolvedValue(["8"]);
    expect((await send("restore")).status).toBe(200);
    mocks.moderate.mockClear();
    mocks.githubIds.mockResolvedValue(["7"]);
    expect((await send("restore")).status).toBe(403);
    expect(mocks.moderate).not.toHaveBeenCalled();
  });
});

describe("several players at once", () => {
  it("clears everything once, for those who changed", async () => {
    mocks.moderate.mockResolvedValue([
      { id: "a", changed: true, login: "Ann" },
      { id: "b", changed: false, login: "Bob" },
      { id: "c", changed: true, login: "Cat" },
    ]);
    expect((await sendAll("hide", ["a", "b", "c"])).status).toBe(200);
    expect(mocks.cacheDelete.mock.calls).toEqual([
      ["settings:a"],
      ["settings:c"],
    ]);
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledExactlyOnceWith({
      remove: ["Ann", "Cat"],
      removeIds: ["a", "c"],
    });
    expect(purged()).toEqual([
      "leaderboard-places",
      "public-profile:ann",
      "public-profile:cat",
      "board-pages",
    ]);
  });

  it("puts restored players back one at a time, past a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.moderate.mockResolvedValue([
      { id: "a", changed: true, login: "Ann", listed: true },
      { id: "b", changed: true, login: "Bob", listed: false },
      { id: "c", changed: true, login: "Cat", listed: true },
      { id: "d", changed: true, login: "Dan", listed: true },
    ]);
    expect((await sendAll("restore", ["a", "b", "c", "d"])).status).toBe(200);
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledExactlyOnceWith({
      remove: ["Bob"],
      removeIds: ["b"],
    });

    mocks.revalidateTag.mockClear();
    let running = 0;
    const order: string[] = [];
    mocks.addPlayerToBoards.mockImplementation(async ({ id }) => {
      expect(++running).toBe(1);
      order.push(id);
      await new Promise((resolve) => setTimeout(resolve));
      running--;
      if (id === "a") throw new Error("GitHub is down");
    });
    for (const fn of mocks.after) await fn();
    expect(order).toEqual(["a", "c", "d"]);
    expect(purged()).toEqual([
      "public-profile:cat",
      "public-profile:dan",
      "board-pages",
    ]);
  });

  it("changes no one when an admin can't be part of it", async () => {
    mocks.githubIds.mockResolvedValue(["55", "8"]);
    expect((await sendAll("hide", ["a", "b"])).status).toBe(403);
    mocks.githubIds.mockResolvedValue(["55", "7"]);
    expect((await sendAll("restore", ["a", "b"])).status).toBe(403);
    mocks.githubIds.mockResolvedValue(["55"]);
    expect((await sendAll("hide", ["a", "b"])).status).toBe(404);
    expect(mocks.moderate).not.toHaveBeenCalled();

    mocks.githubIds.mockResolvedValue(["55", "8"]);
    expect((await sendAll("restore", ["a", "b"])).status).toBe(200);
  });
});
