import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/users/[login]/open-source/route";

const mocks = vi.hoisted(() => ({
  getOpenSourceContributionsForUser: vi.fn(),
}));

vi.mock("@/lib/open-source-contributions", () => ({
  getOpenSourceContributionsForUser: mocks.getOpenSourceContributionsForUser,
}));

function makeRequest(login = "octocat") {
  return new NextRequest(`http://localhost/api/users/${login}/open-source`);
}

describe("GET /api/users/[login]/open-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns owners for a member with contributions and sets cache headers", async () => {
    const owners = [
      {
        owner: "pytorch",
        ownerType: "Organization",
        avatarUrl: "https://avatars.githubusercontent.com/pytorch",
        totalMergedPrs: 4,
        maxStars: 85000,
        repos: [
          {
            repo: "pytorch/pytorch",
            stars: 85000,
            mergedPrs: 4,
            firstMergedAt: "2026-10-01T00:00:00Z",
            lastMergedAt: "2026-11-01T00:00:00Z",
          },
        ],
      },
    ];
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: true,
      hidden: false,
      owners,
    });

    const res = await GET(makeRequest("octocat"), {
      params: Promise.resolve({ login: "octocat" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=300");
    expect(res.headers.get("Vercel-Cache-Tag")).toBe("public-profile:octocat");
    expect(res.headers.get("Netlify-Cache-Tag")).toBe("public-profile:octocat");
    expect(await res.json()).toEqual({ owners });
  });

  it("returns empty owners for guests", async () => {
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: false,
      hidden: false,
      owners: [],
    });

    const res = await GET(makeRequest("guest-user"), {
      params: Promise.resolve({ login: "guest-user" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ owners: [] });
  });

  it("returns empty owners when the member hid the section", async () => {
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: true,
      hidden: true,
      owners: [],
    });

    const res = await GET(makeRequest("private-member"), {
      params: Promise.resolve({ login: "private-member" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Vercel-Cache-Tag")).toBe(
      "public-profile:private-member"
    );
    expect(res.headers.get("Netlify-Cache-Tag")).toBe(
      "public-profile:private-member"
    );
    expect(await res.json()).toEqual({ owners: [] });
  });

  it("does not create cache tags from invalid GitHub usernames", async () => {
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: false,
      hidden: false,
      owners: [],
    });

    const res = await GET(makeRequest("bad,user"), {
      params: Promise.resolve({ login: "bad,user" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Vercel-Cache-Tag")).toBeNull();
    expect(res.headers.get("Netlify-Cache-Tag")).toBeNull();
  });
});
