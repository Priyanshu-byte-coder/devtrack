// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { conditionalGitHubGet } from "@/lib/github-conditional-fetch";

describe("github-conditional-fetch", () => {
  it("sends If-None-Match and short-circuits cleanly on 304 Not Modified", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(null, {
        status: 304,
        headers: {
          etag: '"etag-v1"',
          "x-ratelimit-remaining": "4999",
        },
      });
    });

    const result = await conditionalGitHubGet<Array<{ full_name: string }>>({
      url: "https://api.github.com/user/repos?per_page=100",
      token: "tok_test",
      etag: '"etag-v1"',
      fetchFn: fetchMock,
    });

    expect(result.notModified).toBe(true);
    expect(result.status).toBe(304);
    expect(result.data).toBeNull();
    expect(result.etag).toBe('"etag-v1"');
    expect(result.rateLimit.remaining).toBe(4999);

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect((init.headers as Record<string, string>)["If-None-Match"]).toBe(
      '"etag-v1"'
    );
  });

  it("returns parsed JSON and stores new ETag on 200 OK", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify([{ full_name: "octo/repo" }]), {
        status: 200,
        headers: {
          etag: '"etag-v2"',
          "last-modified": "Thu, 10 Dec 2026 12:00:00 GMT",
          "x-ratelimit-remaining": "4998",
        },
      });
    });

    const result = await conditionalGitHubGet<Array<{ full_name: string }>>({
      url: "https://api.github.com/user/repos?per_page=100",
      token: "tok_test",
      etag: '"etag-v1"',
      fetchFn: fetchMock,
    });

    expect(result.notModified).toBe(false);
    expect(result.status).toBe(200);
    expect(result.etag).toBe('"etag-v2"');
    expect(result.lastModified).toBe("Thu, 10 Dec 2026 12:00:00 GMT");
    expect(result.data).toEqual([{ full_name: "octo/repo" }]);
  });

  it("retries 429 rate limits and recovers on subsequent 304", async () => {
    const sleep = vi.fn(async () => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: {
            "retry-after": "1",
            "x-ratelimit-remaining": "0",
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { etag: '"etag-v1"', "x-ratelimit-remaining": "4999" },
        })
      );

    const result = await conditionalGitHubGet({
      url: "https://api.github.com/user/repos",
      token: "tok_test",
      etag: '"etag-v1"',
      fetchFn: fetchMock,
      backoff: { sleep, random: () => 0, baseDelayMs: 100 },
    });

    expect(result.notModified).toBe(true);
    expect(result.attempts).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });
});
