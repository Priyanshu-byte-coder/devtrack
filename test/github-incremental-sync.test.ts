// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import {
  backoffMs,
  emptyCheckpoint,
  incrementalSync,
  type SyncPage,
} from "@/lib/github-incremental-sync";

const page = (
  items: string[],
  nextCursor: string | null,
  extra: Partial<SyncPage<string>> = {}
): SyncPage<string> => ({
  items,
  nextCursor,
  etag: "etag-1",
  notModified: false,
  rateLimit: { remaining: 100, resetAt: null },
  ...extra,
});

describe("incrementalSync", () => {
  it("fetches only pages after the stored cursor", async () => {
    const fetchPage = vi.fn(async ({ cursor }: { cursor: string | null }) =>
      cursor === "c1" ? page(["b"], null) : page(["a"], "c1")
    );
    const result = await incrementalSync(
      { cursor: "c1", etag: "etag-0", lastSyncedAt: "2026-12-18T00:00:00Z" },
      fetchPage
    );
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith({ cursor: "c1", etag: "etag-0" });
    expect(result.items).toEqual(["b"]);
    expect(result.checkpoint.cursor).toBeNull();
  });

  it("walks every page on a first sync and stores the last ETag", async () => {
    const pages = [page(["a"], "c1"), page(["b"], "c2", { etag: "etag-2" }), page(["c"], null, { etag: "etag-3" })];
    let i = 0;
    const result = await incrementalSync(emptyCheckpoint, async () => pages[i++]);
    expect(result.items).toEqual(["a", "b", "c"]);
    expect(result.pages).toBe(3);
    expect(result.checkpoint.etag).toBe("etag-3");
    expect(result.checkpoint.lastSyncedAt).not.toBeNull();
  });

  it("treats 304 as no change and keeps the checkpoint", async () => {
    const checkpoint = { cursor: "c9", etag: "etag-9", lastSyncedAt: "2026-12-18T00:00:00Z" };
    const result = await incrementalSync(checkpoint, async () =>
      page([], "c10", { notModified: true })
    );
    expect(result.items).toEqual([]);
    expect(result.checkpoint.cursor).toBe("c9");
    expect(result.checkpoint.etag).toBe("etag-9");
  });

  it("stops when the rate limit runs low and resumes from that cursor", async () => {
    const pages = [
      page(["a"], "c1", { rateLimit: { remaining: 3, resetAt: null } }),
      page(["b"], null),
    ];
    let i = 0;
    const first = await incrementalSync(emptyCheckpoint, async () => pages[i++]);
    expect(first.items).toEqual(["a"]);
    expect(first.stoppedForRateLimit).toBe(true);
    expect(first.checkpoint.cursor).toBe("c1");

    const second = await incrementalSync(first.checkpoint, async ({ cursor }) => {
      expect(cursor).toBe("c1");
      return page(["b"], null);
    });
    expect(second.items).toEqual(["b"]);
    expect(second.stoppedForRateLimit).toBe(false);
  });
});

describe("backoffMs", () => {
  it("grows exponentially with jitter under the ceiling", () => {
    const noLimit = { remaining: 100, resetAt: null };
    expect(backoffMs(0, noLimit, 0, () => 1)).toBe(500);
    expect(backoffMs(1, noLimit, 0, () => 1)).toBe(1000);
    expect(backoffMs(2, noLimit, 0, () => 0.5)).toBe(1000);
    expect(backoffMs(10, noLimit, 0, () => 1)).toBe(30_000);
  });

  it("waits for the reset when the rate limit is nearly empty", () => {
    const now = 1_000_000;
    const wait = backoffMs(0, { remaining: 2, resetAt: 1060 }, now, () => 1);
    expect(wait).toBe(60_000);
  });
});