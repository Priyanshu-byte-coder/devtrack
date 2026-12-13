// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { webcrypto } from "node:crypto";

vi.unmock("@/lib/github-request");

const state = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  store: null as
    import("@/lib/github-sync-store").InMemorySyncCheckpointStore | null,
  StoreClass: null as
    | (new () => import("@/lib/github-sync-store").InMemorySyncCheckpointStore)
    | null,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: vi.fn(),
  },
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(async (key: string) => state.cache.get(key) ?? null),
  cacheGetMany: vi.fn(async (keys: string[]) =>
    keys.map((key) => state.cache.get(key) ?? null)
  ),
  cacheSet: vi.fn(async (key: string, value: unknown) => {
    state.cache.set(key, value);
  }),
  invalidateUserMetricsCache: vi.fn(async () => {}),
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/resolve-metrics-account", () => ({
  resolveGitHubAccountCredentials: vi.fn(),
}));

vi.mock("@/lib/error-handler", () => ({
  logError: vi.fn(),
}));

vi.mock("@/lib/github-sync-store", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/github-sync-store")>();
  state.StoreClass = actual.InMemorySyncCheckpointStore;
  state.store = new actual.InMemorySyncCheckpointStore();
  const proxyStore: import("@/lib/github-sync-store").SyncCheckpointStore = {
    getCheckpoint: (scope) => state.store!.getCheckpoint(scope),
    listUserCheckpoints: (userId, githubAccountId) =>
      state.store!.listUserCheckpoints(userId, githubAccountId),
    acquireLease: (scope, leaseToken, leaseSeconds) =>
      state.store!.acquireLease(scope, leaseToken, leaseSeconds),
    commitPage: (params) => state.store!.commitPage(params),
    releaseLease: (params) => state.store!.releaseLease(params),
    listSyncedCommits: (userId, options) =>
      state.store!.listSyncedCommits(userId, options),
  };
  return {
    ...actual,
    defaultSyncCheckpointStore: proxyStore,
  };
});

import { POST } from "@/app/api/sync/route";
import { resetGitHubRequestState } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { getAllAccounts } from "@/lib/github-accounts";

describe("/api/sync real incremental integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.cache.clear();
    resetGitHubRequestState();
    state.store = new state.StoreClass!();

    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("fetch", vi.fn());

    vi.mocked(getServerSession).mockResolvedValue({
      githubId: "1001",
      githubLogin: "octocat",
      accessToken: "gho_secret_token",
    } as never);
    vi.mocked(resolveAppUser).mockResolvedValue({ id: "app-user-1" });
    vi.mocked(resolveGitHubAccountCredentials).mockResolvedValue({
      githubId: "1001",
      githubLogin: "octocat",
      token: "gho_secret_token",
    });
    vi.mocked(getAllAccounts).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setupDiscoveryAndRepoResponse(repoResponse: () => Response) {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octocat/app",
              html_url: "https://github.com/octocat/app",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
          ]),
          { status: 200, headers: { "x-ratelimit-remaining": "4999" } }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4998" } }
        );
      }
      return repoResponse();
    });
  }

  it("propagates repo-level 401 from POST /api/sync with HTTP 401 and releases all leases", async () => {
    setupDiscoveryAndRepoResponse(
      () =>
        new Response(JSON.stringify({ message: "Bad credentials" }), {
          status: 401,
        })
    );

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("token_expired");
    expect(JSON.stringify(body)).not.toContain("gho_secret_token");

    const checkpoints = await state.store!.listUserCheckpoints("app-user-1");
    for (const cp of checkpoints) {
      expect(cp.leaseToken).toBeNull();
    }
  });

  it("propagates repo-level 429 from POST /api/sync with HTTP 429, Retry-After header, and releases all leases", async () => {
    const resetEpoch = Math.floor(Date.now() / 1000) + 180;
    setupDiscoveryAndRepoResponse(
      () =>
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 429,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(resetEpoch),
            "retry-after": "180",
          },
        })
    );

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
    expect(body.rateLimit.resetAtEpoch).toBeGreaterThanOrEqual(resetEpoch);
    expect(body.rateLimit.resetAtEpoch).toBeLessThanOrEqual(resetEpoch + 2);

    const checkpoints = await state.store!.listUserCheckpoints("app-user-1");
    for (const cp of checkpoints) {
      expect(cp.leaseToken).toBeNull();
    }
  });

  it("keeps account summary healthy when an isolated repo 404s alongside healthy repos and on subsequent 304", async () => {
    let run = 0;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        run++;
        if (run >= 2) {
          return new Response(null, {
            status: 304,
            headers: { etag: '"repos-v1"', "x-ratelimit-remaining": "4995" },
          });
        }
        return new Response(
          JSON.stringify([
            {
              full_name: "octocat/missing",
              html_url: "https://github.com/octocat/missing",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octocat/healthy",
              html_url: "https://github.com/octocat/healthy",
              pushed_at: "2026-12-10T11:01:00.000Z",
            },
          ]),
          {
            status: 200,
            headers: { etag: '"repos-v1"', "x-ratelimit-remaining": "4999" },
          }
        );
      }

      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4998" } }
        );
      }

      if (body.variables?.name === "missing") {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }

      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octocat/healthy",
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: "sha-healthy-route",
                        authoredDate: "2026-12-10T11:01:00.000Z",
                        messageHeadline: "healthy commit",
                        url: "https://github.com/octocat/healthy/commit/sha-healthy-route",
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200, headers: { "x-ratelimit-remaining": "4997" } }
      );
    });

    const firstRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.reposSynced).toBe(1);
    expect(firstBody.reposFailed).toBe(1);
    expect(firstBody.commitsInserted).toBe(1);
    expect(firstBody.summary.status).toBe("completed");
    expect(firstBody.summary.failedReposCount).toBe(1);

    const secondRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(secondRes.status).toBe(200);
    const secondBody = await secondRes.json();
    expect(secondBody.notModified).toBe(true);
    expect(secondBody.errorsCount).toBe(0);
    expect(secondBody.summary.status).toBe("completed");
  });

  it("D1 route integration: transient discovery release failure recovers cleanly and persistent release outage returns 200 without duplicating on immediate 409 retry", async () => {
    const store = state.store!;
    const origRelease = store.releaseLease.bind(store);
    let failCount = 0;
    let mode: "transient" | "outage" = "transient";
    vi.spyOn(store, "releaseLease").mockImplementation(async (params) => {
      if (params.scope.repoFullName === "__repositories__") {
        failCount++;
        if (mode === "transient" && failCount === 1) {
          throw new Error("Transient release error");
        }
        if (mode === "outage") {
          throw new Error("Persistent release outage");
        }
      }
      return origRelease(params);
    });

    const setupOkSyncFetch = () => {
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/user/repos")) {
          return new Response(
            JSON.stringify([
              {
                full_name: "octocat/app",
                html_url: "https://github.com/octocat/app",
                pushed_at: "2026-12-10T11:00:00.000Z",
              },
            ]),
            { status: 200, headers: { etag: '"d1-route"' } }
          );
        }
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (String(body.query).includes("contributionsCollection")) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: "MDQ6VXNlcjE=",
                  contributionsCollection: {
                    commitContributionsByRepository: [],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              repository: {
                url: "https://github.com/octocat/app",
                description: null,
                defaultBranchRef: {
                  target: {
                    history: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [
                        {
                          oid: "sha-d1-route",
                          authoredDate: "2026-12-10T11:00:00.000Z",
                          messageHeadline: "d1 route commit",
                          url: "https://github.com/octocat/app/commit/sha-d1-route",
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
          { status: 200 }
        );
      });
    };

    setupOkSyncFetch();
    const transientRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(transientRes.status).toBe(200);
    const transientBody = await transientRes.json();
    expect(transientBody.commitsInserted).toBe(1);
    expect(transientBody.summary.status).toBe("completed");
    expect(transientBody.summary.inProgress).toBe(false);

    // Now test sustained release outage on a fresh store
    state.store = new state.StoreClass!();
    const outageStore = state.store;
    const origOutageRelease = outageStore.releaseLease.bind(outageStore);
    mode = "outage";
    vi.spyOn(outageStore, "releaseLease").mockImplementation(async (params) => {
      if (params.scope.repoFullName === "__repositories__") {
        throw new Error("Sustained release outage");
      }
      return origOutageRelease(params);
    });

    const outageRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(outageRes.status).toBe(200);
    const outageBody = await outageRes.json();
    expect(outageBody.commitsInserted).toBe(1);
    expect(outageBody.summary.inProgress).toBe(true);

    // Immediate retry hits 409 alreadySyncing without duplicate sync
    const retryRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(retryRes.status).toBe(409);
    const retryBody = await retryRes.json();
    expect(retryBody.alreadySyncing).toBe(true);
    expect(await outageStore.listSyncedCommits("app-user-1")).toHaveLength(1);
  });
});
