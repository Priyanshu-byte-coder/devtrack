import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mockGithubRequest = vi.fn();
const mockCacheGet = vi.fn();
const mockCacheSet = vi.fn();

vi.mock("@/lib/github-request", () => ({
  githubRequest: (...args: unknown[]) => mockGithubRequest(...args),
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: (...args: unknown[]) => mockCacheGet(...args),
  cacheSet: (...args: unknown[]) => mockCacheSet(...args),
}));

import { getFollowing } from "@/lib/github-following";

function page(logins: string[]) {
  return {
    ok: true,
    json: async () => logins.map((login) => ({ login })),
  };
}

function fullPage(prefix: string) {
  return page(Array.from({ length: 100 }, (_, i) => `${prefix}${i}`));
}

describe("getFollowing", () => {
  const originalPlaywright = process.env.PLAYWRIGHT_TEST;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PLAYWRIGHT_TEST;
    mockCacheGet.mockResolvedValue(null);
    mockCacheSet.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalPlaywright === undefined) delete process.env.PLAYWRIGHT_TEST;
    else process.env.PLAYWRIGHT_TEST = originalPlaywright;
  });

  it("returns the fixture set under Playwright without touching cache or GitHub", async () => {
    process.env.PLAYWRIGHT_TEST = "true";
    const result = await getFollowing("someone");
    expect(result).toEqual(new Set(["octocat", "dev-four"]));
    expect(mockCacheGet).not.toHaveBeenCalled();
    expect(mockGithubRequest).not.toHaveBeenCalled();
  });

  it("serves a cached list without calling GitHub", async () => {
    mockCacheGet.mockResolvedValue(["alice", "bob"]);
    const result = await getFollowing("Viewer");
    expect(result).toEqual(new Set(["alice", "bob"]));
    expect(mockCacheGet).toHaveBeenCalledWith("github:following:v1:viewer");
    expect(mockGithubRequest).not.toHaveBeenCalled();
  });

  it("falls back to GitHub when the cache read throws", async () => {
    mockCacheGet.mockRejectedValue(new Error("redis down"));
    mockGithubRequest.mockResolvedValueOnce(page(["Alice"]));
    const result = await getFollowing("viewer");
    expect(result).toEqual(new Set(["alice"]));
  });

  it("lowercases logins, skips non-string logins and caches the result", async () => {
    mockGithubRequest.mockResolvedValueOnce({
      ok: true,
      json: async () => [{ login: "Alice" }, { login: 42 }, null, {}, { login: "BOB" }],
    });
    const result = await getFollowing("viewer", "tok");
    expect(result).toEqual(new Set(["alice", "bob"]));
    expect(mockCacheSet).toHaveBeenCalledWith(
      "github:following:v1:viewer",
      ["alice", "bob"],
      6 * 60 * 60
    );
  });

  it("sends the bearer token and encodes the login in the URL", async () => {
    mockGithubRequest.mockResolvedValueOnce(page([]));
    await getFollowing("a/b", "secret");
    const [url, init] = mockGithubRequest.mock.calls[0];
    expect(url).toContain("/users/a%2Fb/following?per_page=100&page=1");
    expect(init.headers.Authorization).toBe("Bearer secret");
    expect(init.cache).toBe("no-store");
  });

  it("omits the Authorization header when no token is given", async () => {
    mockGithubRequest.mockResolvedValueOnce(page([]));
    await getFollowing("viewer");
    const [, init] = mockGithubRequest.mock.calls[0];
    expect(init.headers).not.toHaveProperty("Authorization");
  });

  it("keeps paging while pages are full and stops at the first short page", async () => {
    mockGithubRequest
      .mockResolvedValueOnce(fullPage("a"))
      .mockResolvedValueOnce(page(["last"]));
    const result = await getFollowing("viewer");
    expect(mockGithubRequest).toHaveBeenCalledTimes(2);
    expect(result.size).toBe(101);
    expect(result.has("last")).toBe(true);
  });

  it("stops after 10 pages even if every page is full", async () => {
    mockGithubRequest.mockImplementation(async () => fullPage("x"));
    await getFollowing("viewer");
    expect(mockGithubRequest).toHaveBeenCalledTimes(10);
  });

  it("returns an empty uncached set when GitHub answers with an error", async () => {
    mockGithubRequest.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    const result = await getFollowing("viewer");
    expect(result.size).toBe(0);
    expect(mockCacheSet).not.toHaveBeenCalled();
  });

  it("returns an empty uncached set when the body is not an array", async () => {
    mockGithubRequest.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ message: "nope" }),
    });
    const result = await getFollowing("viewer");
    expect(result.size).toBe(0);
    expect(mockCacheSet).not.toHaveBeenCalled();
  });

  it("returns an empty uncached set when the request throws", async () => {
    mockGithubRequest.mockRejectedValueOnce(new Error("network"));
    const result = await getFollowing("viewer");
    expect(result.size).toBe(0);
    expect(mockCacheSet).not.toHaveBeenCalled();
  });

  it("still returns the list when caching it fails", async () => {
    mockGithubRequest.mockResolvedValueOnce(page(["alice"]));
    mockCacheSet.mockRejectedValueOnce(new Error("redis down"));
    const result = await getFollowing("viewer");
    expect(result).toEqual(new Set(["alice"]));
  });
});
