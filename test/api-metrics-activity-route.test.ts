import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/activity/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  fetchFn: vi.fn(),
  organizationsConfig: {} as Record<string, boolean>,
  usersQueryGithubId: [] as string[],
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

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (_column: string, githubId: string) => {
          mocks.usersQueryGithubId.push(githubId);
          return {
            single: async () => ({
              data: { organizations_config: mocks.organizationsConfig },
              error: null,
            }),
          };
        },
      }),
    }),
  },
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
    mocks.organizationsConfig = {};
    mocks.usersQueryGithubId = [];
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
      if (url.includes("/users/alice/events?")) {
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

    mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
      const url = String(rawUrl);
      if (url.includes("/users/alice-work/events?")) {
        return jsonResponse(workEvents);
      }
      if (url.includes("/users/alice/events?")) {
        return jsonResponse(primaryEvents);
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

  describe("event source", () => {
    const EMPTY_DISCUSSIONS = {
      data: { viewer: { repositoryDiscussionComments: { nodes: [] } } },
    };

    function authHeader(init?: RequestInit) {
      return new Headers(init?.headers).get("authorization") ?? "";
    }

    function calledUrls() {
      return mocks.fetchFn.mock.calls.map(([url]) => String(url));
    }

    function twoAccounts() {
      mocks.getAllAccounts.mockResolvedValue([
        { githubId: "gh-1", githubLogin: "alice", token: "tok-primary" },
        { githubId: "gh-2", githubLogin: "alice-work", token: "tok-work" },
      ]);
    }

    it("requests the documented /users/{login}/events endpoint, not /user/events", async () => {
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/users/alice/events?")) {
          return jsonResponse(makePushEvents(2, "alice/private-app"));
        }
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse({ message: "Not Found" }, 404);
      });

      const res = await GET(makeRequest());
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.items.map((item: { repo: string }) => item.repo)).toEqual([
        "alice/private-app",
        "alice/private-app",
      ]);

      const urls = calledUrls();
      expect(urls).toContain(
        "https://api.github.com/users/alice/events?per_page=100"
      );
      expect(urls.some((url) => url.includes("/user/events"))).toBe(false);
      expect(urls.some((url) => url.includes("/events/public"))).toBe(false);
    });

    it("requests each combined account's events with that account's own token", async () => {
      twoAccounts();
      const seen: Array<[string, string]> = [];
      mocks.fetchFn.mockImplementation(
        async (rawUrl: string, init?: RequestInit) => {
          const url = String(rawUrl);
          if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
          seen.push([url, authHeader(init)]);
          return jsonResponse([]);
        }
      );

      const res = await GET(makeRequest("accountId=combined"));
      expect(res.status).toBe(200);
      expect(seen).toHaveLength(2);
      expect(seen).toEqual(
        expect.arrayContaining([
          [
            "https://api.github.com/users/alice/events?per_page=100",
            "Bearer tok-primary",
          ],
          [
            "https://api.github.com/users/alice-work/events?per_page=100",
            "Bearer tok-work",
          ],
        ])
      );
    });

    it("falls back to public events when the events endpoint has a server error", async () => {
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/users/alice/events?")) {
          return jsonResponse({ message: "Server Error" }, 502);
        }
        if (url.includes("/users/alice/events/public?")) {
          return jsonResponse(makePushEvents(1, "alice/public-app"));
        }
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse({ message: "Unexpected URL" }, 500);
      });

      const res = await GET(makeRequest());
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.items).toHaveLength(1);
      expect(body.items[0].repo).toBe("alice/public-app");
    });

    it("returns token_expired without trying the public fallback when the token is revoked", async () => {
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse({ message: "Bad credentials" }, 401);
      });

      const res = await GET(makeRequest());
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "token_expired" });
      expect(calledUrls().some((url) => url.includes("/events/public"))).toBe(
        false
      );
    });

    it("returns token_expired when the public fallback itself gets a 401", async () => {
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/users/alice/events?")) {
          return jsonResponse({ message: "Server Error" }, 500);
        }
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse({ message: "Bad credentials" }, 401);
      });

      const res = await GET(makeRequest());
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "token_expired" });
    });

    it("returns 429 without trying the public fallback when GitHub rate limits the request", async () => {
      const resetEpoch = Math.floor(Date.now() / 1000) + 600;
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return new Response(
          JSON.stringify({ message: "API rate limit exceeded" }),
          {
            status: 403,
            headers: {
              "content-type": "application/json",
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(resetEpoch),
            },
          }
        );
      });

      const res = await GET(makeRequest());
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).not.toBeNull();
      expect(calledUrls().some((url) => url.includes("/events/public"))).toBe(
        false
      );
    });

    it("returns token_expired in combined mode when every account's token is revoked", async () => {
      twoAccounts();
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse({ message: "Bad credentials" }, 401);
      });

      const res = await GET(makeRequest("accountId=combined"));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "token_expired" });
    });

    it("keeps healthy accounts in combined mode when one linked token is revoked", async () => {
      twoAccounts();
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        if (url.includes("/users/alice/events?")) {
          return jsonResponse(makePushEvents(1, "alice/app"));
        }
        return jsonResponse({ message: "Bad credentials" }, 401);
      });

      const res = await GET(makeRequest("accountId=combined"));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.items.map((item: { repo: string }) => item.repo)).toEqual([
        "alice/app",
      ]);
    });
  });

  describe("excluded organizations", () => {
    const EMPTY_DISCUSSIONS = {
      data: { viewer: { repositoryDiscussionComments: { nodes: [] } } },
    };

    function stubEvents() {
      const events = [
        ...makePushEvents(1, "alice/app"),
        ...makePushEvents(1, "Hidden-Org/secret").map((e) => ({
          ...e,
          id: "hidden-1",
        })),
        ...makePushEvents(1, "visible-org/lib").map((e) => ({
          ...e,
          id: "visible-1",
        })),
      ];
      mocks.fetchFn.mockImplementation(async (rawUrl: string) => {
        const url = String(rawUrl);
        if (url.includes("/graphql")) return jsonResponse(EMPTY_DISCUSSIONS);
        return jsonResponse(events);
      });
    }

    function repos(body: { items: Array<{ repo: string }> }) {
      return body.items.map((item) => item.repo).sort();
    }

    it("leaves out events from orgs switched off in Settings, case-insensitively", async () => {
      mocks.organizationsConfig = { "hidden-org": false, "visible-org": true };
      stubEvents();

      const res = await GET(makeRequest());
      expect(res.status).toBe(200);
      expect(repos(await res.json())).toEqual(["alice/app", "visible-org/lib"]);
      expect(mocks.usersQueryGithubId).toEqual(["gh-1"]);
    });

    it("applies a Settings change without waiting for the activity cache", async () => {
      stubEvents();

      const first = await GET(makeRequest());
      expect(repos(await first.json())).toHaveLength(3);

      mocks.organizationsConfig = { "hidden-org": false };
      const second = await GET(makeRequest());
      expect(repos(await second.json())).toEqual([
        "alice/app",
        "visible-org/lib",
      ]);
      // Served from the cache: one events call and one GraphQL call in total.
      expect(mocks.fetchFn).toHaveBeenCalledTimes(2);
    });

    it("still shows an excluded org when that org is selected explicitly", async () => {
      mocks.organizationsConfig = { "hidden-org": false };
      stubEvents();

      const res = await GET(makeRequest("accountId=org:gh-1:hidden-org"));
      expect(res.status).toBe(200);
      expect(repos(await res.json())).toEqual(["Hidden-Org/secret"]);
    });
  });
});
