import { describe, it, expect, vi } from "vitest";
import {
  InMemorySyncCheckpointStore,
  runIncrementalGraphQLSync,
  computeBackoffDelayMs,
} from "@/lib/github-incremental-sync";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

interface MockItem {
  id: string;
}

const SAMPLE_QUERY = `
  query($cursor: String) {
    viewer {
      repositories(first: 2, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { id }
      }
    }
  }
`;

function extractSamplePage(data: unknown) {
  const d = data as {
    viewer: {
      repositories: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: MockItem[];
      };
    };
  };
  return {
    items: d.viewer.repositories.nodes,
    endCursor: d.viewer.repositories.pageInfo.endCursor,
    hasNextPage: d.viewer.repositories.pageInfo.hasNextPage,
  };
}

describe("github-incremental-sync", () => {
  it("persists cursor and ETag across incremental sync runs", async () => {
    const store = new InMemorySyncCheckpointStore();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              viewer: {
                repositories: {
                  pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
                  nodes: [{ id: "repo-1" }],
                },
              },
            },
          }),
          {
            status: 200,
            headers: {
              etag: '"etag-v1"',
              "x-ratelimit-remaining": "4999",
            },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              viewer: {
                repositories: {
                  pageInfo: { hasNextPage: false, endCursor: "cursor-2" },
                  nodes: [{ id: "repo-2" }],
                },
              },
            },
          }),
          {
            status: 200,
            headers: {
              "x-ratelimit-remaining": "4998",
            },
          }
        )
      );

    const result = await runIncrementalGraphQLSync({
      checkpointKey: "user:octocat:repos",
      store,
      token: "gho_test",
      query: SAMPLE_QUERY,
      extractPage: extractSamplePage,
      fetchFn: fetchMock,
    });

    expect(result.notModified).toBe(false);
    expect(result.pagesFetched).toBe(2);
    expect(result.items).toEqual([{ id: "repo-1" }, { id: "repo-2" }]);
    expect(result.checkpoint.cursor).toBe("cursor-2");
    expect(result.checkpoint.etag).toBe('"etag-v1"');
    expect(result.checkpoint.itemsSynced).toBe(2);
    expect(result.rateLimitRemaining).toBe(4998);

    const persisted = await store.get("user:octocat:repos");
    expect(persisted?.cursor).toBe("cursor-2");
    expect(persisted?.etag).toBe('"etag-v1"');
  });

  it("short-circuits on 304 Not Modified using stored ETag", async () => {
    const store = new InMemorySyncCheckpointStore();
    await store.set({
      key: "user:octocat:repos",
      cursor: "cursor-2",
      etag: '"etag-v1"',
      lastSyncedAt: "2026-01-01T00:00:00.000Z",
      itemsSynced: 2,
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(null, {
        status: 304,
        headers: { "x-ratelimit-remaining": "4998" },
      })
    );

    const result = await runIncrementalGraphQLSync({
      checkpointKey: "user:octocat:repos",
      store,
      token: "gho_test",
      query: SAMPLE_QUERY,
      extractPage: extractSamplePage,
      fetchFn: fetchMock,
    });

    expect(result.notModified).toBe(true);
    expect(result.pagesFetched).toBe(0);
    expect(result.items).toEqual([]);
    expect(result.checkpoint.itemsSynced).toBe(2);

    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)["If-None-Match"]).toBe(
      '"etag-v1"'
    );
  });

  it("retries with exponential backoff on 429 and recovers", async () => {
    const store = new InMemorySyncCheckpointStore();
    const sleepMock = vi.fn(async () => {});

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 60),
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              viewer: {
                repositories: {
                  pageInfo: { hasNextPage: false, endCursor: "cursor-1" },
                  nodes: [{ id: "repo-1" }],
                },
              },
            },
          }),
          {
            status: 200,
            headers: { "x-ratelimit-remaining": "4900" },
          }
        )
      );

    const result = await runIncrementalGraphQLSync({
      checkpointKey: "user:octocat:repos",
      store,
      token: "gho_test",
      query: SAMPLE_QUERY,
      extractPage: extractSamplePage,
      fetchFn: fetchMock,
      backoff: {
        baseDelayMs: 100,
        maxDelayMs: 1000,
        maxRetries: 2,
        sleep: sleepMock,
        random: () => 0.5,
      },
    });

    expect(sleepMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).toHaveBeenCalledWith(50);
    expect(result.items).toEqual([{ id: "repo-1" }]);
  });

  it("throws GitHubRateLimitError when maxRetries are exhausted", async () => {
    const store = new InMemorySyncCheckpointStore();
    const sleepMock = vi.fn(async () => {});

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("rate limited", {
        status: 429,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 60),
        },
      })
    );

    await expect(
      runIncrementalGraphQLSync({
        checkpointKey: "user:octocat:repos",
        store,
        token: "gho_test",
        query: SAMPLE_QUERY,
        extractPage: extractSamplePage,
        fetchFn: fetchMock,
        backoff: {
          baseDelayMs: 10,
          maxRetries: 1,
          sleep: sleepMock,
          random: () => 0.5,
        },
      })
    ).rejects.toBeInstanceOf(GitHubRateLimitError);

    expect(sleepMock).toHaveBeenCalledTimes(1);
  });

  it("computes bounded exponential backoff with jitter", () => {
    expect(computeBackoffDelayMs(0, 1000, 60_000, () => 0.5)).toBe(500);
    expect(computeBackoffDelayMs(2, 1000, 60_000, () => 0.5)).toBe(2000);
    expect(computeBackoffDelayMs(10, 1000, 5_000, () => 0.5)).toBe(2500);
  });
});
