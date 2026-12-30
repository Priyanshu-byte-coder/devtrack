import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  getUserByUsername: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
  getUserByUsername: mocks.getUserByUsername,
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/github-app", () => ({ resolveServerGitHubToken: vi.fn() }));

vi.mock("@/lib/badge-rate-limit", () => ({
  getBadgeClientIp: () => "127.0.0.1",
  checkBadgeRateLimit: () => ({
    allowed: true,
    remaining: 19,
    reset: Math.floor(Date.now() / 1000) + 60,
  }),
}));

vi.mock("@/lib/error-handler", () => ({ logError: mocks.logError }));

import { getOpenSourceContributionsForUser } from "@/lib/open-source-contributions";
import { GET as getBadge } from "@/app/api/badge/opensource/route";
import { GET as getOwners } from "@/app/api/users/[login]/open-source/route";

const ROW = {
  owner: "pytorch",
  owner_type: "Organization",
  repo: "pytorch/pytorch",
  stars: 85000,
  merged_prs: 4,
  first_merged_at: "2026-10-01T00:00:00Z",
  last_merged_at: "2026-11-01T00:00:00Z",
};

const DB_ERROR = { data: null, error: { code: "57014", message: "timeout" } };

const VISIBLE_WIDGETS = {
  data: { public_widgets: ["streak", "contributions", "opensource"] },
  error: null,
};

/**
 * Mock the two reads the lookup performs: users.public_widgets and
 * open_source_contributions. Defaults to a visible member with contributions.
 */
function lookupReads({
  widgets = VISIBLE_WIDGETS,
  contributions = { data: [ROW], error: null },
}: {
  widgets?: { data: unknown; error: unknown };
  contributions?: { data: unknown; error: unknown };
} = {}) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      const single = vi.fn().mockResolvedValue(widgets);
      const eq = vi.fn(() => ({ single }));
      const select = vi.fn(() => ({ eq }));
      return { select };
    }
    if (table === "open_source_contributions") {
      const order = vi.fn().mockResolvedValue(contributions);
      const eq = vi.fn(() => ({ order }));
      const select = vi.fn(() => ({ eq }));
      return { select };
    }
    throw new Error(`unexpected table ${table}`);
  });
}

function title(svg: string) {
  return svg.match(/<title>(.*?)<\/title>/)?.[1];
}

describe("open-source lookup when a database read fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUserByUsername.mockResolvedValue({
      id: "user-1",
      github_login: "octocat",
    });
  });

  it("rejects instead of reporting a member with no contributions", async () => {
    lookupReads({ contributions: DB_ERROR });

    await expect(getOpenSourceContributionsForUser("octocat")).rejects.toEqual(
      DB_ERROR.error
    );
  });

  it("still groups the rows when the read succeeds", async () => {
    lookupReads();

    const result = await getOpenSourceContributionsForUser("octocat");

    expect(result.isMember).toBe(true);
    expect(result.owners).toHaveLength(1);
    expect(result.owners[0]).toMatchObject({
      owner: "pytorch",
      totalMergedPrs: 4,
    });
  });

  it("badge shows the short-lived error badge, not a cached 0 ORGS badge", async () => {
    lookupReads({ contributions: DB_ERROR });

    const res = await getBadge(
      new NextRequest("http://localhost/api/badge/opensource?user=octocat")
    );
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(title(body)).toBe("DevTrack open source: unavailable");
    expect(body).not.toContain("NO MERGES YET");
  });

  it("owners API returns an uncached 500, not an empty list cached for 5 minutes", async () => {
    lookupReads({ contributions: DB_ERROR });

    const res = await getOwners(
      new NextRequest("http://localhost/api/users/octocat/open-source"),
      { params: Promise.resolve({ login: "octocat" }) }
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).not.toHaveProperty("owners");
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it("rejects instead of treating a member as visible when the widgets read fails", async () => {
    lookupReads({ widgets: DB_ERROR });

    await expect(getOpenSourceContributionsForUser("octocat")).rejects.toThrow(
      "Public widgets unavailable"
    );
    expect(mocks.supabaseFrom).not.toHaveBeenCalledWith(
      "open_source_contributions"
    );
  });

  it("badge shows the short-lived error badge when the widgets read fails", async () => {
    lookupReads({ widgets: DB_ERROR });

    const res = await getBadge(
      new NextRequest("http://localhost/api/badge/opensource?user=octocat")
    );
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(title(body)).toBe("DevTrack open source: unavailable");
    expect(body).not.toContain("merged into");
  });

  it("owners API returns an uncached 500 when the widgets read fails", async () => {
    lookupReads({ widgets: DB_ERROR });

    const res = await getOwners(
      new NextRequest("http://localhost/api/users/octocat/open-source"),
      { params: Promise.resolve({ login: "octocat" }) }
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).not.toHaveProperty("owners");
    expect(mocks.logError).toHaveBeenCalledOnce();
  });
});
