import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  getUserByUsername: vi.fn(),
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

vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));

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

function mockLookup(publicWidgets: unknown, rows: unknown[] = [ROW]) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      const single = vi.fn().mockResolvedValue({
        data: { public_widgets: publicWidgets },
        error: null,
      });
      const eq = vi.fn(() => ({ single }));
      const select = vi.fn(() => ({ eq }));
      return { select };
    }
    if (table === "open_source_contributions") {
      const order = vi.fn().mockResolvedValue({ data: rows, error: null });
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

function makeOwnersRequest(login = "octocat") {
  return new NextRequest(`http://localhost/api/users/${login}/open-source`);
}

function makeBadgeRequest(user = "octocat") {
  return new NextRequest(
    `http://localhost/api/badge/opensource?user=${encodeURIComponent(user)}`
  );
}

describe("open-source widget visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUserByUsername.mockResolvedValue({
      id: "user-1",
      github_login: "octocat",
    });
  });

  it("reports the section as hidden when public_widgets omits opensource", async () => {
    mockLookup(["streak", "contributions"]);

    await expect(getOpenSourceContributionsForUser("octocat")).resolves.toEqual(
      {
        isMember: true,
        hidden: true,
        owners: [],
      }
    );
    expect(mocks.supabaseFrom.mock.calls.map(([table]) => table)).toEqual([
      "users",
    ]);
  });

  it("returns contributions when public_widgets includes opensource", async () => {
    mockLookup(["streak", "opensource"]);

    const result = await getOpenSourceContributionsForUser("octocat");

    expect(result.hidden).toBe(false);
    expect(result.owners).toHaveLength(1);
    expect(result.owners[0]).toMatchObject({
      owner: "pytorch",
      totalMergedPrs: 4,
    });
  });

  it("shows contributions for legacy members without a widget array", async () => {
    mockLookup(null);

    const result = await getOpenSourceContributionsForUser("octocat");

    expect(result.hidden).toBe(false);
    expect(result.owners).toHaveLength(1);
  });

  it("hides the owners list from the public API through the real lookup", async () => {
    mockLookup(["streak", "contributions"]);

    const res = await getOwners(makeOwnersRequest("octocat"), {
      params: Promise.resolve({ login: "octocat" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ owners: [] });
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=300");
  });

  it("returns the 404 badge for a hidden member through the real lookup", async () => {
    mockLookup(["streak", "contributions"]);

    const res = await getBadge(makeBadgeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toContain("user not found");
    expect(title(body)).not.toContain("merged into");
  });

  it("renders the badge for a visible member through the real lookup", async () => {
    mockLookup(["streak", "opensource"]);

    const res = await getBadge(makeBadgeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(title(body)).toBe(
      "DevTrack: merged into 1 org (1k+ stars), 4 merged PRs"
    );
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octocat");
  });
});
