import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  update: vi.fn(),
  error: null as { message: string } | null,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      update: (values: unknown) => {
        db.update(values);
        return { eq: async () => ({ error: db.error }) };
      },
    }),
  },
}));
vi.mock("@/lib/metrics-cache", () => ({ cacheDelete: vi.fn() }));

import { GET, POST } from "@/app/api/unsubscribe/route";
import { generateUnsubscribeToken } from "@/lib/weekly-digest";

const UID = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";

function link(params: Record<string, string>) {
  const url = new URL("https://devtrack.example/api/unsubscribe");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

const post = (params: Record<string, string>, body: string) =>
  POST(
    new Request(link(params), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    })
  );
const fromPage = (params: Record<string, string>) => post(params, "confirm=1");
const oneClick = (params: Record<string, string>) =>
  post(params, "List-Unsubscribe=One-Click");

const heading = (html: string) => html.match(/<h1>(.*?)<\/h1>/)?.[1];

async function expectPage(res: Response, status: number, title: string) {
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-robots-tag")).toBe("noindex");
  const html = await res.text();
  expect(heading(html)).toBe(title);
  expect(html).toContain('<meta name="color-scheme" content="dark">');
  return html;
}

const BROKEN = "This link doesn&#39;t work";

/** Every way a link can be wrong. */
const badLinks = () => [
  { name: "no uid", params: { token: "x" }, status: 400 },
  { name: "no token", params: { uid: UID }, status: 400 },
  { name: "a malformed uid", params: { uid: "nope", token: "x" }, status: 400 },
  { name: "a made-up token", params: { uid: UID, token: "x" }, status: 403 },
  {
    name: "someone else's token",
    params: { uid: UID, token: generateUnsubscribeToken(OTHER) },
    status: 403,
  },
];

beforeEach(() => {
  vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-unsub");
  vi.stubEnv("NEXTAUTH_URL", "https://devtrack.example");
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.update.mockClear();
  db.error = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a person gets a page", () => {
  it("asking them to confirm a good link", async () => {
    const res = await GET(
      new Request(link({ uid: UID, token: generateUnsubscribeToken(UID) }))
    );
    const html = await expectPage(
      res,
      200,
      "Unsubscribe from the weekly digest?"
    );
    expect(html).toContain('<button type="submit">Unsubscribe</button>');
    expect(existsSync("public/email/letter.png")).toBe(true);
    expect(html).toContain('src="/email/letter.png"');
    expect(db.update).not.toHaveBeenCalled();
  });

  it("with the same words for every bad link, opened or submitted", async () => {
    const seen = new Set<string>();
    for (const { params, status } of badLinks()) {
      const opened = await GET(
        new Request(link(params as Record<string, string>))
      );
      seen.add(await expectPage(opened, status, BROKEN));
      const submitted = await fromPage(params as Record<string, string>);
      seen.add(await expectPage(submitted, status, BROKEN));
    }
    expect(seen.size).toBe(1);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("that is the same the first time and when already unsubscribed", async () => {
    const params = { uid: UID, token: generateUnsubscribeToken(UID) };
    const first = await expectPage(
      await fromPage(params),
      200,
      "You have been unsubscribed"
    );
    const again = await expectPage(
      await fromPage(params),
      200,
      "You have been unsubscribed"
    );
    expect(again).toBe(first);
    expect(first).toContain("https://devtrack.example/dashboard/settings");
    expect(first).not.toContain(UID);
  });

  it("when saving fails", async () => {
    db.error = { message: "down" };
    const html = await expectPage(
      await fromPage({ uid: UID, token: generateUnsubscribeToken(UID) }),
      500,
      "That didn&#39;t go through"
    );
    expect(html).not.toContain("down");
  });
});

describe("a mail client's one-click POST gets a bare answer", () => {
  it("empty when it worked", async () => {
    const res = await oneClick({
      uid: UID,
      token: generateUnsubscribeToken(UID),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(db.update).toHaveBeenCalledWith({ weekly_digest_opt_in: false });
  });

  it("as JSON for every bad link", async () => {
    for (const { name, params, status } of badLinks()) {
      const res = await oneClick(params as Record<string, string>);
      expect(res.status, name).toBe(status);
      expect(res.headers.get("content-type"), name).toMatch(
        /^application\/json/
      );
      expect(Object.keys(await res.json()), name).toEqual(["error"]);
    }
    expect(db.update).not.toHaveBeenCalled();
  });

  it("as JSON when saving fails, so the client tries again", async () => {
    db.error = { message: "down" };
    const res = await oneClick({
      uid: UID,
      token: generateUnsubscribeToken(UID),
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "Failed to process unsubscribe request",
    });
  });
});
