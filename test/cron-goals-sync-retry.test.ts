import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cursor: null as string | null,
  rows: ["a", "b"].map((id) => ({
    user_id: id, encrypted_token: "token", token_iv: "iv",
    users: { github_login: id },
  })),
  sync: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/cron-auth", () => ({ validateCronRequest: () => null }));
vi.mock("@/lib/crypto", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/goals-sync", () => ({ syncGoalsForUser: mocks.sync }));
vi.mock("@/lib/cron-batch", () => ({
  claimCronBatch: async () => ({
    cursor: mocks.cursor,
    finish: async (cursor: string | null) => { mocks.cursor = cursor; },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    rpc: mocks.rpc,
    from: () => {
      let filter = (_id: string) => true;
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        eq: (_: string, id: string) => { filter = (v) => v === id; return q; },
        gt: (_: string, id: string) => { filter = (v) => v > id; return q; },
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: mocks.rows.filter((r) => filter(r.user_id)), error: null }).then(resolve),
      };
      return q;
    },
  },
}));

import { GET } from "@/app/api/cron/goals-sync/route";

describe("scheduled goal sync retries", () => {
  beforeEach(() => {
    mocks.cursor = null;
    mocks.sync.mockReset();
    mocks.rpc.mockReset().mockResolvedValue({ error: null });
  });

  it.each([false, true])("retries once and continues past a persistent failure: %s", async (persistent) => {
    mocks.sync.mockImplementation(async (id: string) => {
      if (id === "a" && (persistent || mocks.sync.mock.calls.length === 1))
        throw new Error("GitHub unavailable");
    });
    const first = await GET(new Request("http://localhost"));
    expect(await first.json()).toMatchObject({ retrying: 1, hasMore: true });
    expect(mocks.cursor).toBe("retry:a");
    const second = await GET(new Request("http://localhost"));
    expect(await second.json()).toMatchObject({
      processed: persistent ? 1 : 2, failed: persistent ? 1 : 0, hasMore: false,
    });
    expect(mocks.sync.mock.calls.map(([id]) => id)).toEqual(["a", "a", "b"]);
    expect(mocks.cursor).toBeNull();
  });
});
