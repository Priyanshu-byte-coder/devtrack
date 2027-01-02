import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  rpc: vi.fn(),
  accounts: vi.fn(),
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
  after: [] as Array<() => unknown>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => mocks.after.push(fn),
}));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    rpc: mocks.rpc,
    from: () => ({
      select: () => ({
        in: async (_: string, ids: string[]) => ({
          data: mocks.accounts(ids),
          error: null,
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/public-profile-tags", () => ({
  invalidatePublicProfile: vi.fn(),
}));
vi.mock("@/lib/metrics-cache", () => ({ cacheDelete: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({
  LEADERBOARD_PERIODS: ["all", "month", "week"],
  clearLeaderboardCache: mocks.clearLeaderboardCache,
  addPlayerToBoards: mocks.addPlayerToBoards,
}));

import { getToken } from "next-auth/jwt";
import { GET as exportPlaces } from "@/app/api/admin/export/places/route";
import { GET as exportPlayers } from "@/app/api/admin/export/route";
import { POST as hide } from "@/app/api/admin/players/[id]/hide/route";
import { POST as restore } from "@/app/api/admin/players/[id]/restore/route";
import { POST as review } from "@/app/api/admin/players/[id]/review/route";
import { POST as bulk } from "@/app/api/admin/players/bulk/route";
import { DELETE as deleteView } from "@/app/api/admin/views/[id]/route";
import { POST as saveView } from "@/app/api/admin/views/route";
import { adminIds, isAdminId } from "@/lib/admin/access";
import { proxy } from "@/proxy";

const ROOT = path.resolve(__dirname, "..");
const context = { params: Promise.resolve({ id: "user-1" }) };
const send = (body: object) =>
  new Request("http://localhost/api/admin", {
    method: "POST",
    body: JSON.stringify(body),
  });
const post = (reason: unknown = "Automated commits") => send({ reason });

const asAdmin = () =>
  mocks.session.mockResolvedValue({ githubId: "7", githubLogin: "boss" });

/** Answers each database function with the given result. */
const database = (answers: Record<string, unknown>) =>
  mocks.rpc.mockImplementation(async (name: string) =>
    name in answers
      ? { data: answers[name], error: null }
      : { data: null, error: { message: `unexpected ${name}` } }
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.after.length = 0;
  vi.stubEnv("ADMIN_GITHUB_IDS", "7, 8");
  mocks.clearLeaderboardCache.mockResolvedValue(undefined);
  mocks.addPlayerToBoards.mockResolvedValue(undefined);
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  mocks.accounts.mockImplementation((ids: string[]) =>
    ids.map(() => ({ github_id: "55" }))
  );
});

describe("who is an admin", () => {
  it.each([
    ["nobody when unset", undefined, []],
    ["nobody when empty", " , ", []],
    ["ids with spaces", " 7 ,8,", ["7", "8"]],
    ["nobody when one entry is a username", "7,octocat", []],
    ["nobody when one entry is a zero", "0", []],
  ])("%s", (_, value, ids) => {
    vi.stubEnv("ADMIN_GITHUB_IDS", value);
    expect([...adminIds()]).toEqual(ids);
  });

  it("needs the exact id", () => {
    expect(isAdminId("7")).toBe(true);
    for (const id of ["77", "", undefined, null, 7])
      expect(isAdminId(id)).toBe(false);
  });
});

describe("the proxy", () => {
  const visit = async (githubId: string) => {
    vi.mocked(getToken).mockResolvedValue({ githubId, role: "admin" });
    return proxy(new NextRequest("http://localhost/admin/players"));
  };

  it("answers 404 to everyone else, whatever role their token claims", async () => {
    const response = await visit("9");
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("lets admins in", async () => {
    expect((await visit("7")).status).toBe(200);
  });
});

describe("every admin page and route checks for itself", () => {
  const files = (dir: string, name: string) =>
    readdirSync(path.join(ROOT, dir), { recursive: true })
      .map(String)
      .filter((file) => path.basename(file) === name)
      .map((file) => path.join(ROOT, dir, file));

  it("pages call requireAdminPage before anything else", () => {
    const pages = files("src/app/admin", "page.tsx");
    expect(pages.length).toBeGreaterThanOrEqual(9);
    for (const page of pages) {
      const body = readFileSync(page, "utf8").split("export default")[1];
      expect(body.match(/await [\w(]+/)?.[0], page).toBe(
        "await requireAdminPage("
      );
    }
    expect(existsSync(path.join(ROOT, "src/app/admin/layout.tsx"))).toBe(true);
  });

  it("covers every route below", () => {
    expect(files("src/app/api/admin", "route.ts")).toHaveLength(8);
  });

  it.each([
    ["signed out", null],
    ["signed in", { githubId: "9", githubLogin: "player" }],
  ])("routes answer 404 when %s", async (_, session) => {
    mocks.session.mockResolvedValue(session);
    const responses = await Promise.all([
      hide(post(), context),
      restore(post(), context),
      bulk(send({ action: "hide", ids: ["a"], reason: "Automated" })),
      review(send({ checked: true }), context),
      saveView(send({ name: "India", query: "country=IN" })),
      deleteView(send({}), context),
      exportPlayers(new Request("http://localhost/api/admin/export")),
      exportPlaces(new Request("http://localhost/api/admin/export/places")),
    ]);
    expect(responses.map((r) => r.status)).toEqual(Array(8).fill(404));
    expect(mocks.accounts).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("hiding and restoring", () => {
  beforeEach(asAdmin);

  it("hides the player and takes them off the saved boards", async () => {
    database({
      admin_moderate_players: [{ id: "user-1", changed: true, login: "ann" }],
    });
    const response = await hide(post("  Automated commits "), context);
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_moderate_players", {
      p_action: "hide",
      p_user_ids: ["user-1"],
      p_reason: "Automated commits",
      p_actor_id: "7",
      p_actor_login: "boss",
    });
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledWith({
      remove: ["ann"],
    });
    expect(mocks.after).toHaveLength(0);
  });

  it.each([
    ["back on the boards when they had opted in", true, 1],
    ["not listed when they had opted out", false, 0],
  ])("restores a player: %s", async (_, listed, added) => {
    database({
      admin_moderate_players: [
        { id: "user-1", changed: true, login: "ann", listed },
      ],
    });
    expect((await restore(post(), context)).status).toBe(200);
    for (const fn of mocks.after) await fn();
    expect(mocks.addPlayerToBoards).toHaveBeenCalledTimes(added);
  });

  it.each([["no"], ["    a    "], ["x".repeat(501)], [null], [["a reason"]]])(
    "asks for a real reason: %j",
    async (reason) => {
      expect((await hide(post(reason), context)).status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalled();
    }
  );

  it.each(["7", "8"])("refuses to hide an admin: %s", async (github_id) => {
    mocks.accounts.mockReturnValue([{ github_id }]);
    expect((await hide(post(), context)).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("reports unknown and already hidden players", async () => {
    mocks.accounts.mockReturnValueOnce([]);
    expect((await hide(post(), context)).status).toBe(404);
    database({
      admin_moderate_players: [{ id: "user-1", changed: false, login: "ann" }],
    });
    expect((await hide(post(), context)).status).toBe(409);
    expect(mocks.clearLeaderboardCache).not.toHaveBeenCalled();
  });

  it("keeps database errors to itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database({});
    const response = await hide(post(), context);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("unexpected");
  });

  it("succeeds when a cache can't be cleared: the change is saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.clearLeaderboardCache.mockRejectedValue(new Error("Redis down"));
    database({
      admin_moderate_players: [{ id: "user-1", changed: true, login: "ann" }],
    });
    expect((await hide(post(), context)).status).toBe(200);
  });
});

describe("several players at once", () => {
  const hideAll = (ids: unknown, action = "hide") =>
    bulk(send({ action, ids, reason: "Automated commits" }));

  beforeEach(asAdmin);

  it("clears the saved boards once, for those who changed", async () => {
    database({
      admin_moderate_players: [
        { id: "a", changed: true, login: "ann" },
        { id: "b", changed: false, login: "bob" },
        { id: "c", changed: true, login: "cat" },
      ],
    });
    const response = await hideAll(["a", "b", "c", "a"]);
    expect(await response.json()).toEqual({ changed: 2 });
    expect(mocks.rpc.mock.calls[0][1].p_user_ids).toEqual(["a", "b", "c"]);
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledOnce();
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledWith({
      remove: ["ann", "cat"],
    });
  });

  it("refuses them all when one is an admin or gone", async () => {
    mocks.accounts.mockReturnValueOnce([
      { github_id: "55" },
      { github_id: "7" },
    ]);
    expect((await hideAll(["a", "b"])).status).toBe(403);
    mocks.accounts.mockReturnValueOnce([{ github_id: "55" }]);
    expect((await hideAll(["a", "b"])).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [[], "hide"],
    [Array.from({ length: 51 }, (_, i) => `id-${i}`), "hide"],
    ["a", "hide"],
    [[1], "hide"],
    [["a"], "delete"],
  ])("refuses a request it can't read", async (ids, action) => {
    expect((await hideAll(ids, action)).status).toBe(400);
    expect(mocks.accounts).not.toHaveBeenCalled();
  });
});

describe("review marks and saved views", () => {
  beforeEach(asAdmin);

  it("saves a check with its note", async () => {
    database({ admin_review_player: { changed: true } });
    const response = await review(
      send({ checked: true, note: " A real person " }),
      context
    );
    expect(response.status).toBe(200);
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({
      p_checked: true,
      p_note: "A real person",
    });
    expect((await review(send({ note: "x" }), context)).status).toBe(400);
  });

  it("saves only filters it knows", async () => {
    database({ admin_save_view: true });
    const save = (query: string) => saveView(send({ name: "India", query }));
    expect((await save("country=IN&evil=1&sort=email&page=4")).status).toBe(
      201
    );
    expect(mocks.rpc.mock.calls[0][1].p_query).toBe("country=IN");
    expect((await save("evil=1")).status).toBe(400);
    database({ admin_save_view: false });
    expect((await save("country=IN")).status).toBe(409);
  });
});

describe("the export", () => {
  const row = {
    login: "=HYPERLINK(1)",
    status: "listed",
    joined_at: "2027-01-01T00:00:00Z",
    flags: ["commit_rate"],
  };
  const download = () =>
    exportPlayers(
      new Request("http://localhost/api/admin/export?flagged=1&page=3")
    );

  beforeEach(asAdmin);

  it("is filtered, safe to open in a spreadsheet, and logged", async () => {
    database({
      admin_list_players: { total: 1, rows: [row], countries: [] },
      admin_log_export: null,
    });
    const response = await download();
    expect(response.headers.get("content-disposition")).toContain(".csv");
    expect(await response.text()).toContain("\n'=HYPERLINK(1),listed");
    expect(mocks.rpc.mock.calls[0][1].p).toMatchObject({
      flagged: true,
      offset: 0,
      limit: 5000,
    });
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_log_export", {
      p_actor_id: "7",
      p_actor_login: "boss",
      p_note: "1 players, flagged=1",
    });
  });

  it("gives nothing out when it can't be logged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database({ admin_list_players: { total: 1, rows: [row], countries: [] } });
    expect((await download()).status).toBe(500);
  });
});
