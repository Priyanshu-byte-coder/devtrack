import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  host: vi.fn(),
  rpc: vi.fn(),
  accounts: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: mocks.host() }),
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
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/metrics-cache", () => ({ cacheDelete: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({
  LEADERBOARD_PERIODS: ["all", "month", "week"],
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
}));

import { getToken } from "next-auth/jwt";
import { GET as exportPlaces } from "@/app/api/admin/export/places/route";
import { GET as exportPlayers } from "@/app/api/admin/export/route";
import { POST as hide } from "@/app/api/admin/players/[id]/hide/route";
import { POST as restore } from "@/app/api/admin/players/[id]/restore/route";
import { findPlayer, getPlayer } from "@/lib/admin/data";
import { POST as review } from "@/app/api/admin/players/[id]/review/route";
import { POST as bulk } from "@/app/api/admin/players/bulk/route";
import { DELETE as deleteView } from "@/app/api/admin/views/[id]/route";
import { POST as saveView } from "@/app/api/admin/views/route";
import { adminIds, isAdminId, isFreshAdmin } from "@/lib/admin/access";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { proxy } from "@/proxy";

const ROOT = path.resolve(__dirname, "..");
const context = { params: Promise.resolve({ id: "user-1" }) };
const send = (body: object) =>
  new Request("http://localhost/api/admin", {
    method: "POST",
    body: JSON.stringify(body),
  });
const post = (reason: unknown = "Automated commits") => send({ reason });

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

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("ADMIN_GITHUB_IDS", "7, 8");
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
    expect(pages.length).toBeGreaterThanOrEqual(11);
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
    expect(Object.keys(answers).length).toBeGreaterThanOrEqual(11);
    return Object.entries(answers);
  };

  it.each([
    ["signed out", null],
    ["signed in", signedIn("9")],
  ])("routes answer 404 when %s", async (_, session) => {
    mocks.session.mockResolvedValue(session);
    for (const [route, { status }] of await callAll())
      expect(status, route).toBe(404);
    expect(mocks.accounts).not.toHaveBeenCalled();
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

    await expect(requireAdminPage()).rejects.toMatchObject({
      digest: expect.stringContaining("404"),
    });

    // On the real address the same admin gets through to the handler.
    mocks.host.mockReturnValue(
      new URL(process.env.NEXTAUTH_URL ?? "https://devtrack.live").host
    );
    expect((await hide(post("no"), context)).status).toBe(400);
  });
});

describe("hiding and restoring", () => {
  beforeEach(asAdmin);

  it("saves the change with its reason and the admin's name", async () => {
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
    await restore(post(), context);
    expect(mocks.rpc.mock.lastCall?.[1].p_action).toBe("restore");
  });

  it.each([["no"], ["    a    "], ["x".repeat(501)], [null], [["a reason"]]])(
    "asks for a real reason: %j",
    async (reason) => {
      expect((await hide(post(reason), context)).status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalled();
    }
  );

  it("reports unknown and already hidden players", async () => {
    mocks.accounts.mockReturnValueOnce([]);
    expect((await hide(post(), context)).status).toBe(404);
    database({
      admin_moderate_players: [{ id: "user-1", changed: false, login: "ann" }],
    });
    expect((await hide(post(), context)).status).toBe(409);
  });

  it("keeps database errors to itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    database({});
    const response = await hide(post(), context);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("unexpected");
  });
});

describe("several players at once", () => {
  const hideAll = (ids: unknown, action = "hide") =>
    bulk(send({ action, ids, reason: "Automated commits" }));

  beforeEach(asAdmin);

  it("sends each of them once, and counts those who changed", async () => {
    database({
      admin_moderate_players: [
        { id: "a", changed: true, login: "ann" },
        { id: "b", changed: false, login: "bob" },
      ],
    });
    const response = await hideAll(["a", "b", "a"]);
    expect(await response.json()).toEqual({ changed: 1 });
    expect(mocks.rpc.mock.calls[0][1].p_user_ids).toEqual(["a", "b"]);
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
      send({
        checked: true,
        flags: ["commit_rate"],
        note: " A real person ",
      }),
      context
    );
    expect(response.status).toBe(200);
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({
      p_checked: true,
      p_flags: ["commit_rate"],
      p_note: "A real person",
    });
    expect((await review(send({ note: "x" }), context)).status).toBe(400);
  });

  it("needs the flags the admin saw, but only to check", async () => {
    database({ admin_review_player: { changed: true } });
    for (const flags of [undefined, "burst", ["burst", "toString"]])
      expect(
        (await review(send({ checked: true, flags }), context)).status
      ).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect((await review(send({ checked: false }), context)).status).toBe(200);
    database({ admin_review_player: { changed: false } });
    expect(
      (await review(send({ checked: true, flags: ["burst"] }), context)).status
    ).toBe(409);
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

describe("looking up one player", () => {
  it("asks for the whole username, not the first page of a search", async () => {
    database({ admin_list_players: { total: 1, rows: [{ id: "u9" }] } });
    expect(await findPlayer(" @Raj ")).toEqual({ id: "u9" });
    expect(mocks.rpc.mock.lastCall?.[1].p).toEqual({ login: "Raj", limit: 1 });
    database({ admin_list_players: { total: 0, rows: [] } });
    expect(await findPlayer("nobody")).toBeNull();
    mocks.rpc.mockClear();
    expect(await findPlayer(" @ ")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("finds nobody for an id Postgres can't read", async () => {
    expect(await getPlayer("\0")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

it("deletes a saved view, once", async () => {
  asAdmin();
  const remove = () => deleteView(send({}), context);
  database({ admin_delete_view: true });
  expect((await remove()).status).toBe(200);
  expect(mocks.rpc).toHaveBeenLastCalledWith("admin_delete_view", {
    p_id: "user-1",
    p_actor_id: "7",
    p_actor_login: "boss",
  });
  database({ admin_delete_view: false });
  expect((await remove()).status).toBe(404);
});

describe("the exports", () => {
  const player = {
    login: "=HYPERLINK(1)",
    status: "listed",
    joined_at: "2027-01-01T00:00:00Z",
    flags: ["commit_rate"],
  };
  const place = { key: "pune", name: "Pune", region: "Goa", country: "IN" };
  const from = (site?: string) => ({
    headers: site ? { "sec-fetch-site": site } : undefined,
  });
  const download = (site?: string) =>
    exportPlayers(
      new Request(
        "http://localhost/api/admin/export?flagged=1&page=3",
        from(site)
      )
    );
  const downloadPlaces = (site?: string) =>
    exportPlaces(
      new Request(
        "http://localhost/api/admin/export/places?kind=city&q=new+pune&page=2",
        from(site)
      )
    );
  const both = [
    ["players", download, "admin_list_players", player, "flagged=1"],
    ["places", downloadPlaces, "admin_places", place, "kind=city&q=new pune"],
  ] as const;

  beforeEach(asAdmin);

  it("is filtered, safe to open in a spreadsheet, and logged", async () => {
    database({
      admin_list_players: { total: 1, rows: [player], sources: [] },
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

  it("has the places with their state and country", async () => {
    database({
      admin_places: { total: 1, rows: [place] },
      admin_log_export: null,
    });
    const response = await downloadPlaces();
    expect(response.headers.get("content-disposition")).toMatch(
      /devtrack-places-\d{4}-\d\d-\d\d\.csv"$/
    );
    expect(await response.text()).toMatch(
      /^city,state,country,players.*\nPune,Goa,IN,/
    );
    expect(mocks.rpc.mock.calls[0][1].p).toMatchObject({
      kind: "city",
      offset: 0,
      limit: 5000,
    });
  });

  it.each(both)(
    "says in the log and the filename when %s are cut short",
    async (name, get, list, row, filters) => {
      database({
        [list]: { total: 7210, rows: [row, row] },
        admin_log_export: null,
      });
      const response = await get();
      expect(response.headers.get("content-disposition")).toContain(
        '-first-2.csv"'
      );
      expect(mocks.rpc.mock.lastCall?.[1].p_note).toBe(
        `first 2 of 7210 ${name}, ${filters}`
      );
    }
  );

  it.each(both)(
    "can't be started from another site: %s",
    async (_, get, list, row) => {
      database({ [list]: { total: 1, rows: [row] }, admin_log_export: null });
      for (const site of ["cross-site", "same-site"])
        expect((await get(site)).status, site).toBe(403);
      expect(mocks.rpc).not.toHaveBeenCalled();
      for (const site of ["same-origin", "none"])
        expect((await get(site)).status, site).toBe(200);
    }
  );

  it.each(both)(
    "gives nothing out when it can't be logged: %s",
    async (_, get, list, row) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      database({ [list]: { total: 1, rows: [row] } });
      expect((await get()).status).toBe(500);
    }
  );
});
