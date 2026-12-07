import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/activity/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  fetchFn: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: mocks.getAllAccounts,
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeRequest(query = ""): NextRequest {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(`http://localhost/api/metrics/activity${suffix}`);
}

function makePushEvents(count: number, repoName = "alice/app") {
  return Array.from({ length: count }, (_, index) => {
    const id = String(index + 1);
    const minute = String(59 - index).padStart(2, "0");
    return {
      id,
      type: "PushEvent",
      created_at: `2026-12-01T12:${minute}:00Z`,
      repo: { name: repoName },
      payload: {
        ref: "refs/heads/main",
        head: `sha-${id}`,
        commits: [{ sha: `sha-${id}` }],
      },
    };
  });
}

describe("GET /api/metrics/activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (
      globalThis as { metricsMemoryCache?: Map<string, unknown> }
    ).metricsMemoryCache?.clear();

    vi.stubGlobal("fetch", mocks.fetchFn);

    mocks.getSessionWithToken.mockResolvedValue({
      accessToken: "tok-primary",
      session: {
        githubId: "gh-1",
        githubLogin: "alice",
      },
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-1", githubLogin: "alice", token: "tok-primary" },
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("slices each page from the full cached feed without mutating the cached entry", async () => {
    const events = makePushEvents(15);

    mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
      const url = String(rawUrl);
      if (url.includes("/user/events")) {
        return jsonResponse(events);
      }
      if (url.includes("/graphql")) {
        return jsonResponse({
          data: {
            viewer: {
              repositoryDiscussionComments: {
                nodes: [],
              },
            },
          },
        });
      }
      return jsonResponse({ message: "Unexpected URL" }, 500);
    });

    const page1Res = await GET(makeRequest("limit=10&offset=0"));
    expect(page1Res.status).toBe(200);
    const page1 = await page1Res.json();
    expect(page1.items.map((item: { id: string }) => item.id)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(2);

    const page2Res = await GET(makeRequest("limit=10&offset=10"));
    expect(page2Res.status).toBe(200);
    const page2 = await page2Res.json();
    expect(page2.items.map((item: { id: string }) => item.id)).toEqual([
      "11",
      "12",
      "13",
      "14",
      "15",
    ]);
    // Second request must be served from the in-process cache
    expect(mocks.fetchFn).toHaveBeenCalledTimes(2);

    const page3Res = await GET(makeRequest("limit=5&offset=2"));
    expect(page3Res.status).toBe(200);
    const page3 = await page3Res.json();
    expect(page3.items.map((item: { id: string }) => item.id)).toEqual([
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(2);
  });

  it("preserves the full cached feed across paginated combined-account requests", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-1", githubLogin: "alice", token: "tok-primary" },
      { githubId: "gh-2", githubLogin: "alice-work", token: "tok-work" },
    ]);

    const primaryEvents = makePushEvents(6, "alice/app");
    const workEvents = makePushEvents(6, "alice-work/lib").map((ev, idx) => ({
      ...ev,
      id: `work-${idx + 1}`,
      created_at: `2026-12-01T11:${String(59 - idx).padStart(2, "0")}:00Z`,
    }));

    mocks.fetchFn.mockImplementation(
      async (rawUrl: string, init?: RequestInit) => {
        const url = String(rawUrl);
        const auth = new Headers(init?.headers).get("authorization") ?? "";
        if (url.includes("/user/events")) {
          return jsonResponse(
            auth.includes("tok-work") ? workEvents : primaryEvents
          );
        }
        if (url.includes("/graphql")) {
          return jsonResponse({
            data: {
              viewer: {
                repositoryDiscussionComments: {
                  nodes: [],
                },
              },
            },
          });
        }
        return jsonResponse({ message: "Unexpected URL" }, 500);
      }
    );

    const firstRes = await GET(
      makeRequest("accountId=combined&limit=5&offset=0")
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.items).toHaveLength(5);
    expect(firstBody.items.map((item: { id: string }) => item.id)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);

    const secondRes = await GET(
      makeRequest("accountId=combined&limit=5&offset=10")
    );
    expect(secondRes.status).toBe(200);
    const secondBody = await secondRes.json();
    expect(secondBody.items.map((item: { id: string }) => item.id)).toEqual([
      "work-5",
      "work-6",
    ]);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(4);
  });
});
