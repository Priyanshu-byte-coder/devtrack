// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, HEAD } from "@/app/api/public-page/[key]/route";
import {
  publicPageKey,
  publicPageRewritePath,
  publicPageSourceFromKey,
} from "@/lib/public-page-cache";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

const call = (key: string, query = "", method = "GET") =>
  (method === "HEAD" ? HEAD : GET)(
    new NextRequest(`https://devtrack.live/api/public-page/${key}${query}`, {
      method,
    }),
    { params: Promise.resolve({ key }) }
  );

const fetchedUrl = () => new URL(String(vi.mocked(fetch).mock.calls[0][0]));

beforeEach(() =>
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response("<html>ok</html>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    )
  )
);
afterEach(() => vi.unstubAllGlobals());

describe("public page keys", () => {
  it("gives every page its own path, so Netlify keeps them apart", () => {
    const paths = ["/", "/leaderboard", "/top/python", "/u/octocat"].map(
      publicPageRewritePath
    );
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths)
      expect(path).toMatch(/^\/api\/public-page\/[\w-]+$/);
  });

  it("round-trips a page with its query", () => {
    const source = "/leaderboard?period=week&lang=Go";
    expect(publicPageSourceFromKey(publicPageKey(source))).toBe(source);
  });

  it("rejects keys it didn't make", () => {
    expect(publicPageSourceFromKey("not base64!")).toBeNull();
    // Decodes, but not to a path on this site.
    expect(
      publicPageSourceFromKey(publicPageKey("https://evil.example"))
    ).toBeNull();
    // Lenient decoding: a non-canonical spelling of a key must not name the same page.
    const key = publicPageKey("/u/octocat"); // ends in "dA"
    expect(publicPageSourceFromKey(key.slice(0, -1) + "B")).toBeNull();
  });
});

describe("GET /api/public-page/[key]", () => {
  it("renders the page the key names", async () => {
    const res = await call(publicPageKey("/u/octocat"));
    expect(res.status).toBe(200);
    expect(fetchedUrl().pathname).toBe("/u/octocat");
    expect(fetchedUrl().searchParams.get("_pub")).toBe("1");
    expect(res.headers.get("netlify-cdn-cache-control")).toContain("durable");
  });

  it("ignores a query that names another page", async () => {
    await call(publicPageKey("/"), "?src=%2Fu%2Fevil");
    expect(fetchedUrl().pathname).toBe("/");
  });

  it("returns 404 for an unknown key without rendering", async () => {
    const res = await call("bm9wZQ");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a key carrying parameters the page doesn't read", async () => {
    const res = await call(publicPageKey("/u/octocat?zz=1"));
    expect(res.status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("serves HEAD without a body", async () => {
    const res = await call(publicPageKey("/leaderboard"), "", "HEAD");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });
});
