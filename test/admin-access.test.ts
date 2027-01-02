import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  host: vi.fn(),
  rpc: vi.fn(),
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
  after: [] as Array<() => unknown>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => mocks.after.push(fn),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: mocks.host() }),
}));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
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
import { GET as exportPlayers } from "@/app/api/admin/export/route";
import { POST as hide } from "@/app/api/admin/players/[id]/hide/route";
import { POST as restore } from "@/app/api/admin/players/[id]/restore/route";
import { adminIds, isAdminId, isFreshAdmin } from "@/lib/admin/access";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { proxy } from "@/proxy";

const ROOT = path.resolve(__dirname, "..");
const context = { params: Promise.resolve({ id: "user-1" }) };
const post = (reason: unknown = "Automated commits") =>
  new Request("http://localhost/api/admin/players/user-1/hide", {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

const HOUR = 3_600_000;
const signedIn = (githubId: string, hoursAgo = 1) => ({
  githubId,
  githubLogin: "boss",
  signedInAt: Date.now() - hoursAgo * HOUR,
});
const asAdmin = () => mocks.session.mockResolvedValue(signedIn("7"));

/** Answers each database function with the given result. */
const database = (answers: Record<string, unknown>) =>
  mocks.rpc.mockImplementation(async (name: string) =>
    name in answers
      ? { data: answers[name], error: null }
      : { data: null, error: { message: `unexpected ${name}` } }
  );

const called = () => mocks.rpc.mock.calls.map(([name]) => name);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.after.length = 0;
  vi.unstubAllEnvs();
  vi.stubEnv("ADMIN_GITHUB_IDS", "7, 8");
  mocks.clearLeaderboardCache.mockResolvedValue(undefined);
  mocks.addPlayerToBoards.mockResolvedValue(undefined);
  mocks.rpc.mockResolvedValue({ data: null, error: null });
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

  it("needs a GitHub sign-in from the last 24 hours", () => {
    expect(isFreshAdmin(signedIn("7", 23.9))).toBe(true);
    expect(isFreshAdmin(signedIn("7", 24))).toBe(false);
    expect(isFreshAdmin(signedIn("9"))).toBe(false);
    expect(isFreshAdmin({ githubId: "7" })).toBe(false);
    expect(isFreshAdmin({ githubId: "7", signedInAt: "now" })).toBe(false);
    expect(isFreshAdmin(null)).toBe(false);
  });
});

describe("the proxy", () => {
  const visit = async (token: { githubId: string; signedInAt?: number }) => {
    vi.mocked(getToken).mockResolvedValue({ ...token, role: "admin" });
    return proxy(new NextRequest("http://localhost/admin/players?q=ann"));
  };

  it("answers 404 to everyone else, whatever role their token claims", async () => {
    const response = await visit(signedIn("9"));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("lets admins in", async () => {
    expect((await visit(signedIn("7"))).status).toBe(200);
  });

  it.each([
    ["a day old", signedIn("7", 25)],
    ["of unknown age", { githubId: "7" }],
  ])("asks an admin to sign in again when theirs is %s", async (_, token) => {
    const response = await visit(token);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/auth/signin?callbackUrl=%2Fadmin%2Fplayers%3Fq%3Dann"
    );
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
    expect(pages.length).toBeGreaterThanOrEqual(6);
    for (const page of pages) {
      const body = readFileSync(page, "utf8").split("export default")[1];
      expect(body.match(/await [\w(]+/)?.[0], page).toBe(
        "await requireAdminPage("
      );
    }
    expect(existsSync(path.join(ROOT, "src/app/admin/layout.tsx"))).toBe(true);
  });

  it("pages send people to sign in, or to a 404", async () => {
    mocks.session.mockResolvedValue(null);
    await expect(requireAdminPage()).rejects.toMatchObject({
      digest: expect.stringContaining("/auth/signin?callbackUrl=%2Fadmin;"),
    });
    mocks.session.mockResolvedValue(signedIn("7", 25));
    await expect(requireAdminPage()).rejects.toMatchObject({
      digest: expect.stringContaining("/auth/signin?callbackUrl=%2Fadmin;"),
    });
    mocks.session.mockResolvedValue(signedIn("9"));
    await expect(requireAdminPage()).rejects.toMatchObject({
      digest: expect.stringContaining("404"),
    });
    asAdmin();
    expect(await requireAdminPage()).toEqual({ githubId: "7", login: "boss" });
  });

  /** Calls every handler of every route file, so a new one is covered too. */
  const callAll = async () => {
    const answers: Record<string, { status: number; body: unknown }> = {};
    for (const file of files("src/app/api/admin", "route.ts")) {
      const route = await import(/* @vite-ignore */ file);
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
        if (!route[method]) continue;
        const response: Response = await route[method](
          new Request("http://localhost/api/admin", {
            method,
            headers: { "content-type": "application/json" },
            body: method === "GET" ? undefined : "{}",
          }),
          { params: Promise.resolve({ id: "user-1", code: "woc-group" }) }
        );
        answers[`${method} ${path.relative(ROOT, file)}`] = {
          status: response.status,
          body: await response.json(),
        };
      }
    }
    expect(Object.keys(answers).length).toBeGreaterThanOrEqual(3);
    return Object.entries(answers);
  };

  it.each([
    ["signed out", null],
    ["signed in", signedIn("9")],
  ])("routes answer 404 when %s", async (_, session) => {
    mocks.session.mockResolvedValue(session);
    for (const [route, { status }] of await callAll())
      expect(status, route).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("routes ask an admin to sign in again after a day", async () => {
    mocks.session.mockResolvedValue(signedIn("7", 25));
    for (const [route, { status, body }] of await callAll()) {
      expect(status, route).toBe(401);
      expect(body, route).toMatchObject({ code: "sign_in_again" });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("routes answer 404 on an old deploy's own address", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    asAdmin();
    vi.stubEnv("DEPLOY_ENV", "production");
    mocks.host.mockReturnValue("6939a1b2--devtrack-984.netlify.app");
    for (const [route, { status }] of await callAll())
      expect(status, route).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();

    // On the real address the same admin gets through to the handler.
    mocks.host.mockReturnValue(
      new URL(process.env.NEXTAUTH_URL ?? "https://devtrack.live").host
    );
    expect((await hide(post("no"), context)).status).toBe(400);
  });
});

describe("hiding and restoring", () => {
  beforeEach(asAdmin);

  it("hides the player and takes them off the saved boards", async () => {
    database({
      admin_get_player: { github_id: "55" },
      admin_hide_player: { changed: true, login: "ann" },
    });
    const response = await hide(post("  Automated commits "), context);
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_hide_player", {
      p_user_id: "user-1",
      p_reason: "Automated commits",
      p_actor_id: "7",
      p_actor_login: "boss",
    });
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledWith({
      remove: ["ann"],
      removeIds: ["user-1"],
    });
    expect(mocks.after).toHaveLength(0);
  });

  it.each([
    ["back on the boards when they had opted in", true, 1],
    ["not listed when they had opted out", false, 0],
  ])("restores a player: %s", async (_, listed, added) => {
    database({
      admin_get_player: { github_id: "55" },
      admin_restore_player: { changed: true, login: "ann", listed },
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
    database({ admin_get_player: { github_id } });
    expect((await hide(post(), context)).status).toBe(403);
    expect(called()).toEqual(["admin_get_player"]);
  });

  it("reports unknown and already hidden players", async () => {
    database({ admin_get_player: null });
    expect((await hide(post(), context)).status).toBe(404);
    database({
      admin_get_player: { github_id: "55" },
      admin_hide_player: { changed: false, login: "ann" },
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
      admin_get_player: { github_id: "55" },
      admin_hide_player: { changed: true, login: "ann" },
    });
    expect((await hide(post(), context)).status).toBe(200);
  });
});

describe("the export", () => {
  const row = {
    login: "=HYPERLINK(1)",
    status: "listed",
    joined_at: "2027-01-01T00:00:00Z",
    flags: ["commit_rate"],
  };
  const download = (from?: string) =>
    exportPlayers(
      new Request("http://localhost/api/admin/export?flagged=1&page=3", {
        headers: from ? { "sec-fetch-site": from } : {},
      })
    );

  beforeEach(asAdmin);

  it("is filtered, safe to open in a spreadsheet, and logged", async () => {
    database({
      admin_list_players: { total: 1, rows: [row], countries: [] },
      admin_log_export: null,
    });
    const response = await download();
    expect(response.headers.get("content-disposition")).toMatch(
      /devtrack-players-\d{4}-\d\d-\d\d\.csv"$/
    );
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

  it("says in the log and the filename when it is cut short", async () => {
    database({
      admin_list_players: { total: 7210, rows: [row, row], countries: [] },
      admin_log_export: null,
    });
    const response = await download();
    expect(response.headers.get("content-disposition")).toContain(
      '-first-2.csv"'
    );
    expect(mocks.rpc.mock.lastCall?.[1].p_note).toBe(
      "first 2 of 7210 players, flagged=1"
    );
  });

  it("can't be started from another site", async () => {
    database({
      admin_list_players: { total: 1, rows: [row], countries: [] },
      admin_log_export: null,
    });
    for (const from of ["cross-site", "same-site"])
      expect((await download(from)).status, from).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    for (const from of ["same-origin", "none"])
      expect((await download(from)).status, from).toBe(200);
  });

  it("gives nothing out when it can't be logged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database({ admin_list_players: { total: 1, rows: [row], countries: [] } });
    expect((await download()).status).toBe(500);
  });
});
