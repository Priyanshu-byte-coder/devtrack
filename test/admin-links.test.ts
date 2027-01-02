import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { rpc: vi.fn() } }));
vi.mock("@/lib/leaderboard", () => ({ LEADERBOARD_PERIODS: [] }));

import {
  createLink,
  getGrowth,
  listActions,
  listLinks,
  setLinkArchived,
} from "@/lib/admin/data";
import {
  linkDestination,
  parseLinkInput,
  shortUrl,
  taggedUrl,
  toSlug,
} from "@/lib/admin/links";

const ORIGIN = "https://devtrack.live";
const input = {
  name: " Winter of Code ",
  destination: "/wrapped?year=2026",
  source: "WhatsApp",
  medium: "community",
  campaign: "winter-of-code",
  code: "WOC-group",
  note: "",
};
const link = {
  ...input,
  name: "Winter of Code",
  source: "whatsapp",
  code: "woc-group",
  note: null,
};

describe("checking a new link", () => {
  it("tidies what was typed", () => {
    expect(parseLinkInput(input, ORIGIN)).toEqual({ ok: true, link });
  });

  it("replaces what the database can't store", () => {
    const given = { ...input, name: "a\u0000b", note: "x\ud83d" };
    expect(parseLinkInput(given, ORIGIN)).toMatchObject({
      link: { name: "a b", note: "x" },
    });
  });

  it.each([
    ["name", "  "],
    ["name", "x".repeat(81)],
    ["destination", "https://evil.example/"],
    ["source", "what's up"],
    ["medium", ""],
    ["campaign", "x".repeat(41)],
    ["code", "ab"],
    ["code", "-abc"],
    ["code", 123],
    ["note", "x".repeat(201)],
  ])("names the field that is wrong: %s %j", (field, value) => {
    const result = parseLinkInput({ ...input, [field]: value }, ORIGIN);
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors)).toEqual([field]);
  });

  it.each([null, "text", [], undefined])("survives %j", (body) => {
    expect(parseLinkInput(body, ORIGIN).ok).toBe(false);
  });
});

describe("the destination", () => {
  it.each([
    ["/", "/"],
    ["/u/ann?ref=bob#rank", "/u/ann?ref=bob#rank"],
    [`${ORIGIN}/top?utm_source=x&page=2&utm_id=1`, "/top?page=2"],
  ])("accepts %s", (value, path) => {
    expect(linkDestination(value, ORIGIN)).toBe(path);
  });

  it.each([
    "",
    "//evil.example",
    "/x/..//evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "https://devtrack.live.evil.example/",
    "/go/other",
    "/%67o/other",
    "/GO/other",
    "/x/../admin",
    "/api/user/settings",
    "/auth/signin",
    "/%",
    `/${"x".repeat(300)}`,
  ])("refuses %s", (value) => {
    expect(linkDestination(value, ORIGIN)).toBeNull();
  });
});

it("builds both links", () => {
  expect(shortUrl(ORIGIN, "woc-group")).toBe(`${ORIGIN}/go/woc-group`);
  expect(taggedUrl(ORIGIN, link)).toBe(
    `${ORIGIN}/wrapped?year=2026&utm_source=whatsapp&utm_medium=community&utm_campaign=winter-of-code&utm_content=woc-group`
  );
});

it("suggests a code from a name", () => {
  expect(toSlug("Diwali Café launch!")).toBe("diwali-cafe-launch");
  expect(toSlug(`${"a".repeat(31)} b`)).toBe("a".repeat(31));
  expect(toSlug("!?")).toBe("");
});

describe("the made-up data", () => {
  afterEach(() => vi.unstubAllEnvs());
  const admin = { githubId: "7", login: "boss" };

  it("creates, archives and restores a link, and logs each", async () => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://placeholder.supabase.co");
    const fresh = { ...link, code: "brand-new" };
    expect(await createLink(fresh, admin)).toMatchObject({
      ok: true,
      link: { ...fresh, clicks: 0, archived_at: null },
    });
    expect(await createLink(fresh, admin)).toEqual({
      ok: false,
      reason: "taken",
    });
    expect((await listLinks())[0].code).toBe("brand-new");

    const archived = await setLinkArchived("brand-new", true, admin);
    expect(archived?.archived_at).not.toBeNull();
    expect((await listLinks())[0].code).not.toBe("brand-new");
    await setLinkArchived("brand-new", false, admin);
    expect(await setLinkArchived("unknown", true, admin)).toBeNull();
    expect((await listActions(1, 10)).rows.map((a) => a.action)).toEqual([
      "link_restore",
      "link_archive",
      "link_create",
    ]);
  });

  it("adds up on the growth page", async () => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://placeholder.supabase.co");
    for (const days of [7, 30, 90]) {
      const growth = await getGrowth(days);
      const sum = (rows: { signups: number }[]) =>
        rows.reduce((total, row) => total + row.signups, 0);
      expect(sum(growth.sources)).toBe(growth.signups);
      expect(sum(growth.sources.filter((s) => s.source))).toBe(
        growth.known_source
      );
      for (const s of growth.sources)
        expect(s.came_back).toBeLessThanOrEqual(s.could_return);
    }
  });
});
