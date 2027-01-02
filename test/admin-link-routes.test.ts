import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn() }));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock("@/lib/leaderboard", () => ({ LEADERBOARD_PERIODS: [] }));

import { POST as archive } from "@/app/api/admin/links/[code]/archive/route";
import { POST as restore } from "@/app/api/admin/links/[code]/restore/route";
import { POST as create } from "@/app/api/admin/links/route";

const FORM = {
  name: " Winter of Code ",
  destination: "https://devtrack.live/wrapped?year=2026&utm_source=old",
  source: "WhatsApp",
  medium: "community",
  campaign: "woc",
  code: "WOC-group",
  note: "",
};
const LINK = {
  name: "Winter of Code",
  destination: "/wrapped?year=2026",
  source: "whatsapp",
  medium: "community",
  campaign: "woc",
  code: "woc-group",
  note: null,
};
const ACTOR = { p_actor_id: "7", p_actor_login: "boss" };

const request = (body: string) =>
  new Request("http://deploy-1.example/api/admin/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
const send = (body: unknown) => create(request(JSON.stringify(body)));
const on = (code: string) => ({ params: Promise.resolve({ code }) });

const session = (githubId: string, age = 60_000) => ({
  githubId,
  githubLogin: "boss",
  signedInAt: Date.now() - age,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ADMIN_GITHUB_IDS", "7");
  vi.stubEnv("NEXTAUTH_URL", "https://devtrack.live");
  mocks.session.mockResolvedValue(session("7"));
  mocks.rpc.mockResolvedValue({ data: null, error: null });
});

describe("who may use the links API", () => {
  const all = () =>
    Promise.all([
      send(FORM),
      archive(request("{}"), on("woc-group")),
      restore(request("{}"), on("woc-group")),
    ]);

  it.each([
    ["signed out", null],
    ["a normal member", session("9")],
  ])("answers 404 to someone %s", async (_, who) => {
    mocks.session.mockResolvedValue(who);
    expect((await all()).map((r) => r.status)).toEqual([404, 404, 404]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("creating a link", () => {
  it("saves the cleaned fields under the admin's name", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: true, link: LINK },
      error: null,
    });
    const response = await send(FORM);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ link: LINK });
    expect(mocks.rpc.mock.calls).toEqual([
      ["admin_create_link", { p: LINK, ...ACTOR }],
    ]);
  });

  it.each([
    ["another site", { destination: "https://evil.example/" }, "destination"],
    ["another short link", { destination: "/go/other" }, "destination"],
    ["a code with a slash", { code: "a/b/c" }, "code"],
    ["a missing source", { source: undefined }, "source"],
    ["a note that is too long", { note: "x".repeat(201) }, "note"],
  ])("refuses %s and says which field", async (_, change, field) => {
    const response = await send({ ...FORM, ...change });
    expect(response.status).toBe(400);
    const { error, errors } = await response.json();
    expect(error).toBe("Check the marked fields.");
    expect(Object.keys(errors)).toEqual([field]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(["", "not json", "null", "[]"])("refuses the body %j", async (b) => {
    expect((await create(request(b))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("says when the code is taken", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: false, reason: "taken" },
      error: null,
    });
    const response = await send(FORM);
    expect(response.status).toBe(409);
    expect((await response.json()).errors.code).toMatch(/Already used/);
  });
});

describe("archiving and restoring", () => {
  it.each([
    ["archives", archive, true],
    ["restores", restore, false],
  ])("%s the link in the address", async (_, route, archived) => {
    mocks.rpc.mockResolvedValue({ data: LINK, error: null });
    const response = await route(request(""), on("woc-group"));
    expect(response.status).toBe(200);
    expect(mocks.rpc.mock.calls).toEqual([
      [
        "admin_archive_link",
        { p_code: "woc-group", p_archived: archived, ...ACTOR },
      ],
    ]);
  });

  it("answers 404 for an unknown code", async () => {
    expect((await archive(request(""), on("nothing"))).status).toBe(404);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("does not ask the database about a malformed code", async () => {
    expect((await archive(request(""), on("%00"))).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

it("keeps database errors to itself", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.rpc.mockResolvedValue({ data: null, error: { message: "secret" } });
  for (const response of [
    await send(FORM),
    await archive(request(""), on("woc-group")),
  ]) {
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret");
  }
});
