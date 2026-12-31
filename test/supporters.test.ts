import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  available: true,
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  limit: vi.fn(),
  cache: vi.fn((loader: () => Promise<string[]>) => loader),
}));

vi.mock("next/cache", () => ({
  unstable_cache: mocks.cache,
}));

vi.mock("@/lib/supabase-admin", () => ({
  get isSupabaseAdminAvailable() {
    return mocks.available;
  },
  supabaseAdmin: { from: mocks.from },
}));

import { getPublicSupporters } from "@/lib/supporters";

describe("getPublicSupporters", () => {
  beforeEach(() => {
    vi.stubEnv("PLAYWRIGHT_TEST", undefined);
    mocks.available = true;
    mocks.from.mockClear().mockReturnValue({ select: mocks.select });
    mocks.select.mockClear().mockReturnValue({ eq: mocks.eq });
    mocks.eq.mockClear().mockReturnValue({ eq: mocks.eq, order: mocks.order });
    mocks.order.mockClear().mockReturnValue({ limit: mocks.limit });
    mocks.limit.mockReset().mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("configures the public supporters cache and its invalidation tag", () => {
    expect(mocks.cache).toHaveBeenCalledWith(
      expect.any(Function),
      ["public-supporters"],
      { revalidate: 3600, tags: ["supporters"] }
    );
  });

  it("returns the Playwright fixture without querying Supabase", async () => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    mocks.available = false;

    await expect(getPublicSupporters()).resolves.toEqual(["playwright-user"]);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("returns an empty wall when the admin client is unavailable", async () => {
    mocks.available = false;

    await expect(getPublicSupporters()).resolves.toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("requests only public sponsors, orders them by login, and limits results", async () => {
    mocks.limit.mockResolvedValue({
      data: [{ github_login: "alice" }, { github_login: "bob" }],
      error: null,
    });

    await expect(getPublicSupporters()).resolves.toEqual(["alice", "bob"]);
    expect(mocks.from).toHaveBeenCalledWith("users");
    expect(mocks.select).toHaveBeenCalledWith("github_login");
    expect(mocks.eq).toHaveBeenCalledTimes(2);
    expect(mocks.eq).toHaveBeenNthCalledWith(1, "is_sponsor", true);
    expect(mocks.eq).toHaveBeenNthCalledWith(2, "is_public", true);
    expect(mocks.order).toHaveBeenCalledWith("github_login");
    expect(mocks.limit).toHaveBeenCalledWith(200);
  });

  it("filters missing, empty and non-string logins while retaining valid logins", async () => {
    mocks.limit.mockResolvedValue({
      data: [
        { github_login: "alice" },
        { github_login: null },
        { github_login: "" },
        { github_login: 42 },
        {},
        { github_login: "bob" },
      ],
      error: null,
    });

    await expect(getPublicSupporters()).resolves.toEqual(["alice", "bob"]);
  });

  it.each([
    { data: [], error: null },
    { data: null, error: null },
    { data: [{ github_login: "partial" }], error: { message: "db down" } },
  ])("returns an empty wall for no usable result (%o)", async (result) => {
    mocks.limit.mockResolvedValue(result);

    await expect(getPublicSupporters()).resolves.toEqual([]);
  });
});
