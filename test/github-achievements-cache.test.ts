import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncGitHubAchievementsForUser as sync } from "@/lib/github-achievements";

const { rows, request } = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  request: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: request }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select() {
        const filters = new Map<string, string>();
        return {
          eq(column: string, value: string) {
            filters.set(column, value);
            return this;
          },
          async single() {
            const matches = [...rows.values()].filter((row) =>
              [...filters].every(([key, value]) => row[key] === value)
            );
            return matches.length === 1
              ? { data: matches[0], error: null }
              : { data: null, error: { code: "PGRST116" } };
          },
        };
      },
      async upsert(
        row: Record<string, unknown>,
        options: { onConflict: string }
      ) {
        const key = options.onConflict
          .split(",")
          .map((col) => row[col])
          .join("/");
        rows.set(key, row);
        return { error: null };
      },
    }),
  },
}));

const alice = { userId: "u1", githubId: "101", githubLogin: "alice" };
const bob = {
  userId: "u1",
  githubId: "202",
  githubLogin: "bob",
  linkedAccountId: "link2",
};

describe("GitHub achievement cache", () => {
  beforeEach(() => {
    rows.clear();
    request.mockReset().mockImplementation(async (url: string) => {
      const title = url.endsWith("/bob") ? "Starstruck" : "Pull Shark";
      return new Response(`<img src="/badge.png" alt="Achievement: ${title}">`);
    });
  });

  it("reuses a fresh single-account result but misses for a second account", async () => {
    const first = await sync(alice);
    expect(first.achievements[0].slug).toBe("pull-shark");
    expect(await sync(alice)).toEqual(first);
    expect((await sync(bob)).achievements[0].slug).toBe("starstruck");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("keeps both concurrent results and scopes the linked row to its connection", async () => {
    const [a, b] = await Promise.all([sync(alice), sync(bob)]);
    expect(rows.size).toBe(2);
    expect(rows.get("u1/202")?.linked_account_id).toBe("link2");
    expect(await sync(bob)).toEqual(b);
    expect(await sync(alice)).toEqual(a);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("falls back only to this account's stale badges on a failed refresh", async () => {
    const first = await sync(alice);
    const second = await sync(bob);
    const stale = "2020-01-01T00:00:00.000Z";
    rows.get("u1/202")!.synced_at = stale;
    request.mockRejectedValueOnce(new Error("offline"));
    expect(await sync(bob)).toEqual({
      ...second,
      syncedAt: stale,
      error: "offline",
    });
    expect(await sync(alice)).toEqual(first);
    expect(rows.get("u1/202")?.fetch_error).toBe("offline");
  });

  it("rejects a stale login if GitHub reports a different account ID", async () => {
    request.mockResolvedValueOnce(
      Response.json({
        data: {
          user: {
            databaseId: 999,
            login: "alice",
            url: "https://github.com/alice",
          },
        },
      })
    );
    const result = await sync({ ...alice, token: "test-token" });
    expect(result.achievements).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rows.get("u1/101")?.fetch_error).toMatch(/different account/);
  });

  it("refreshes URLs on rename and never reuses a reassigned login", async () => {
    await sync(alice);
    const renamed = await sync({ ...alice, githubLogin: "new-name" });
    expect(renamed.achievements[0].url).toContain("/new-name?");
    expect(rows.size).toBe(1);
    request.mockRejectedValueOnce(new Error("offline"));
    expect(
      (await sync({ ...bob, githubLogin: "new-name" })).achievements
    ).toEqual([]);
  });
});
