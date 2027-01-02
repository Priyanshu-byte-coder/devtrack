// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseTouch, TOUCH_COOKIE, TOUCH_SCRIPT } from "@/lib/acquisition";

// There are no types for jsdom in this project.
const { JSDOM, CookieJar } = await vi.importActual<any>("jsdom");

const SITE = "https://devtrack.live";

/** One browser: every visit loads a page with the real script in its head. */
function browser(
  navigator: Record<string, unknown> = {},
  timeZone = "Asia/Kolkata"
) {
  const cookieJar = new CookieJar();
  const raw = () =>
    cookieJar
      .getCookiesSync(SITE)
      .find((cookie: { key: string }) => cookie.key === TOUCH_COOKIE);
  return {
    visit(path: string, referrer?: string) {
      new JSDOM(`<head><script>${TOUCH_SCRIPT}</script></head>`, {
        url: SITE + path,
        referrer,
        cookieJar,
        runScripts: "dangerously",
        beforeParse(window: any) {
          for (const [key, value] of Object.entries(navigator))
            Object.defineProperty(window.navigator, key, { value });
          window.Intl.DateTimeFormat = () => ({
            resolvedOptions: () => ({ timeZone }),
          });
        },
      });
      return this;
    },
    cookie: raw,
    /** What the server makes of it. */
    touch: () => {
      const cookie = raw();
      return cookie ? parseTouch(decodeURIComponent(cookie.value)) : undefined;
    },
  };
}

const NOTHING = {
  source: null,
  medium: null,
  campaign: null,
  content: null,
  referrer_host: null,
  landing: "home",
  via_login: null,
};

describe("the capture script", () => {
  it("keeps a tagged visit for 30 days, readable after GitHub sends people back", () => {
    const b = browser().visit(
      "/wrapped?year=2026&utm_source=WhatsApp&utm_medium=community&utm_campaign=woc&utm_content=woc-group"
    );
    expect(b.touch()).toEqual({
      ...NOTHING,
      source: "whatsapp",
      medium: "community",
      campaign: "woc",
      content: "woc-group",
      landing: "wrapped",
    });
    expect(b.cookie()).toMatchObject({
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
      sameSite: "lax",
      secure: true,
      hostOnly: true,
    });
  });

  it("keeps the other site's name, never the page", () => {
    const b = browser().visit("/", "https://www.reddit.com/r/secret?q=private");
    expect(b.touch()).toEqual({
      ...NOTHING,
      source: "reddit",
      referrer_host: "reddit.com",
    });
    expect(decodeURIComponent(b.cookie().value)).not.toMatch(/secret|private/);
  });

  it("writes nothing when it knows nothing", () => {
    const b = browser()
      .visit("/")
      .visit("/leaderboard", `${SITE}/`)
      .visit("/u/bob", `${SITE}/leaderboard`)
      .visit("/?utm_source=%3Cscript%3E");
    expect(b.cookie()).toBeUndefined();
  });

  it("lets the first tagged visit win, over untagged ones too", () => {
    const b = browser()
      .visit("/", "https://www.google.com/")
      .visit("/", "https://news.ycombinator.com/");
    expect(b.touch()?.source).toBe("google");
    b.visit("/?utm_source=linkedin");
    expect(b.touch()?.source).toBe("linkedin");
    b.visit("/?utm_source=x").visit("/", "https://github.com/");
    expect(b.touch()?.source).toBe("linkedin");
  });

  it("credits the member whose page or personal link it was", () => {
    expect(browser().visit("/?ref=octocat").touch()).toEqual({
      ...NOTHING,
      source: "referral",
      via_login: "octocat",
    });
    // No source: nobody knows where the link was.
    expect(browser().visit("/u/octocat").touch()).toEqual({
      ...NOTHING,
      landing: "u",
      via_login: "octocat",
    });
    expect(
      browser().visit("/u/octocat?utm_source=x&ref=alice").touch()
    ).toMatchObject({ source: "x", landing: "u", via_login: "alice" });
    // Other sites add ?ref=their.domain to links.
    expect(
      browser()
        .visit("/?ref=blog.example.com", "https://blog.example.com/")
        .touch()
    ).toMatchObject({ source: "blog.example.com", via_login: null });
  });

  it("finds the tags of a dashboard link that led to the sign-in page", () => {
    const callback = encodeURIComponent("/dashboard?utm_source=discord");
    expect(
      browser().visit(`/auth/signin?callbackUrl=${callback}`).touch()
    ).toMatchObject({ source: "discord", landing: "dashboard" });
    const elsewhere = encodeURIComponent("https://evil.example/?utm_source=x");
    expect(
      browser().visit(`/auth/signin?callbackUrl=${elsewhere}`).cookie()
    ).toBeUndefined();
  });

  it("doesn't take GitHub's sign-in page for a source", () => {
    const b = browser()
      .visit("/auth/signin", "https://github.com/")
      .visit("/claim", "https://github.com/")
      .visit("/dashboard?utm_source=x", "https://github.com/");
    expect(b.cookie()).toBeUndefined();
  });

  it("leaves the admin panel alone", () => {
    const callback = encodeURIComponent("/admin/growth?utm_source=x");
    const b = browser()
      .visit("/admin/growth?utm_source=x", "https://mail.google.com/")
      .visit(`/auth/signin?callbackUrl=${callback}`);
    expect(b.cookie()).toBeUndefined();
  });

  it("respects Global Privacy Control and skips automated browsers", () => {
    for (const setting of [{ globalPrivacyControl: true }, { webdriver: true }])
      expect(browser(setting).visit("/?utm_source=x").cookie()).toBeUndefined();
  });

  it("sets nothing in European time zones, which would need consent first", () => {
    const visit = (zone: string) =>
      browser({}, zone).visit("/?utm_source=x").cookie();
    for (const zone of [
      "Europe/Berlin",
      "Atlantic/Canary",
      "Asia/Nicosia",
      "Africa/Ceuta",
    ])
      expect(visit(zone), zone).toBeUndefined();
    for (const zone of [
      "Asia/Kolkata",
      "America/New_York",
      "Africa/Cairo",
      "UTC",
    ])
      expect(visit(zone), zone).toBeDefined();
  });

  it("stays within what the server reads, whatever the address holds", () => {
    const long = "a".repeat(40);
    const b = browser().visit(
      `/${"p".repeat(500)}?utm_source=${long}&utm_medium=${long}&utm_campaign=${long}&utm_content=${long}&ref=${"b".repeat(39)}`,
      `https://${`${"c".repeat(60)}.`.repeat(3)}example/`
    );
    expect(b.touch()).toMatchObject({ source: long, landing: "other" });
  });
});

describe("parseTouch", () => {
  const read = (fields: Record<string, string>) =>
    parseTouch(`t${new URLSearchParams(fields)}`);

  it("returns null for junk", () => {
    for (const raw of [
      undefined,
      "",
      "t",
      "r",
      "%E0%A4%A",
      "xs=linkedin",
      "ts=",
      "ts=a b",
      `ts=x&c=${"a".repeat(600)}`,
    ])
      expect(parseTouch(raw), String(raw)).toBeNull();
  });

  it("drops fields that aren't plain tags", () => {
    expect(
      read({
        s: "x",
        m: "<b>social</b>",
        c: "me@example.com",
        n: "a".repeat(41),
        h: "evil.example/path",
        p: "../admin",
        u: "-not-a-login",
      })
    ).toEqual({ ...NOTHING, source: "x", landing: "other" });
  });

  it.each([
    ["t.co", "x"],
    ["l.instagram.com", "instagram"],
    ["com.linkedin.android", "linkedin"],
    ["www.google.co.in", "google"],
    ["mail.google.com", "email"],
    ["www.bing.com", "bing"],
    // Not one of ours, though it ends the same way.
    ["notgithub.com", "notgithub.com"],
    ["blog.example.com", "blog.example.com"],
  ])("names %s %s", (h, source) => {
    expect(read({ h })?.source).toBe(source);
  });

  it("names ChatGPT's own tag like its referrer", () => {
    expect(read({ s: "chatgpt.com" })?.source).toBe("chatgpt");
  });
});

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));

describe("at sign-in", () => {
  let jar: Map<string, { value: string }>;
  beforeEach(() => {
    vi.clearAllMocks();
    jar = new Map();
    mocks.cookies.mockResolvedValue(jar);
  });

  it("reads the cookie once", async () => {
    const { takeTouch } = await import("@/lib/signup-source");
    jar.set(TOUCH_COOKIE, { value: "ts=x&c=launch" });
    jar.set("other", { value: "kept" });
    expect(await takeTouch()).toMatchObject({
      source: "x",
      campaign: "launch",
    });
    expect([...jar.keys()]).toEqual(["other"]);
    expect(await takeTouch()).toBeNull();
  });

  it("deletes a cookie it can't read, and never throws", async () => {
    const { takeTouch } = await import("@/lib/signup-source");
    jar.set(TOUCH_COOKIE, { value: "junk" });
    expect(await takeTouch()).toBeNull();
    expect(jar.size).toBe(0);
    mocks.cookies.mockRejectedValue(new Error("outside a request"));
    expect(await takeTouch()).toBeNull();
  });

  it("saves the source, or that it is unknown", async () => {
    const { recordSignupSource } = await import("@/lib/signup-source");
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const touch = parseTouch("ts=x&u=octocat");
    await recordSignupSource("u1", touch);
    await recordSignupSource("u2", null);
    expect(mocks.rpc.mock.calls).toEqual([
      ["record_signup_source", { p_user_id: "u1", p: touch }],
      ["record_signup_source", { p_user_id: "u2", p: {} }],
    ]);
  });

  it("lets people in when the database can't save it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { recordSignupSource } = await import("@/lib/signup-source");
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202" },
    });
    await expect(recordSignupSource("u1", null)).resolves.toBeUndefined();
    mocks.rpc.mockRejectedValueOnce(new Error("offline"));
    await expect(recordSignupSource("u1", null)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
