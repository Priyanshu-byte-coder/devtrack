import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/users/search/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

function makeRequest(query = "") {
  return new NextRequest(`http://localhost/api/users/search${query}`);
}

describe("GET /api/users/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue({
      session: { githubId: "gh-1", githubLogin: "octocat" },
      accessToken: "gho_test_token",
    });
    mocks.githubRequest.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              { login: "octocat", avatar_url: "https://avatars.example/1.png" },
              { login: "octokitten", avatar_url: "https://avatars.example/2.png" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getSessionWithToken.mockResolvedValue(null);

    const res = await GET(makeRequest("?q=octo"));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns empty users without calling GitHub when query is missing, too short, or too long", async () => {
    for (const qs of ["", "?q=", "?q=%20a%20", `?q=${"a".repeat(40)}`]) {
      const res = await GET(makeRequest(qs));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ users: [] });
    }

    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("queries GitHub with trimmed query, in:login qualifier, per_page=6, and bearer token", async () => {
    const res = await GET(makeRequest("?q=%20octo%20"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      users: [
        { username: "octocat", avatarUrl: "https://avatars.example/1.png" },
        { username: "octokitten", avatarUrl: "https://avatars.example/2.png" },
      ],
    });

    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
    expect(mocks.githubRequest).toHaveBeenCalledWith(
      "https://api.github.com/search/users?q=octo%20in%3Alogin&per_page=6",
      {
        headers: { Authorization: "Bearer gho_test_token" },
        cache: "no-store",
      }
    );
  });

  it("accepts boundary query lengths of 2 and 39 characters", async () => {
    const minRes = await GET(makeRequest("?q=ab"));
    expect(minRes.status).toBe(200);

    const maxQuery = "a".repeat(39);
    const maxRes = await GET(makeRequest(`?q=${maxQuery}`));
    expect(maxRes.status).toBe(200);

    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
  });

  it("returns empty users when GitHub responds with non-OK status", async () => {
    mocks.githubRequest.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Rate limit" }), { status: 403 })
    );

    const res = await GET(makeRequest("?q=octo"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ users: [] });
  });

  it("handles missing items array gracefully", async () => {
    mocks.githubRequest.mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 200 })
    );

    const res = await GET(makeRequest("?q=octo"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ users: [] });
  });
});
