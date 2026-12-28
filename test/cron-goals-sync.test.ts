import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/goals-sync/route";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  sync: vi.fn(),
}));

vi.mock("@/lib/cron-auth", () => ({ validateCronRequest: () => null }));
vi.mock("@/lib/cron-batch", () => ({ claimCronBatch: mocks.claim }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: mocks }));
vi.mock("@/lib/crypto", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/goals-sync", () => ({ syncGoalsForUser: mocks.sync }));

function batch(cursor: string | null, ids = ["a", "b"]) {
  mocks.claim.mockResolvedValue({ cursor, finish: mocks.finish });
  const query = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    data: ids.map((user_id) => ({ user_id, users: { github_login: user_id } })),
    error: null,
  };
  mocks.from.mockReturnValue(query);
  return query;
}

async function run() {
  const response = await GET(
    new Request("https://example.org/api/cron/goals-sync")
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe("scheduled goal sync retries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    batch(null);
    mocks.rpc.mockResolvedValue({ error: null });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("recovers a transient sync failure without repeating rollover", async () => {
    mocks.sync.mockRejectedValueOnce(new Error("temporary"));
    expect(await run()).toEqual({
      processed: 2,
      failed: 0,
      retried: 1,
      hasMore: false,
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.sync.mock.calls.map(([id]) => id)).toEqual(["a", "a", "b"]);
  });

  it("moves on after a persistent rollover failure", async () => {
    const failure = { error: "unavailable" };
    mocks.rpc.mockResolvedValueOnce(failure).mockResolvedValueOnce(failure);
    expect(await run()).toEqual({
      processed: 1,
      failed: 1,
      retried: 1,
      hasMore: false,
    });
    expect(mocks.sync.mock.calls.map(([id]) => id)).toEqual(["b"]);
    expect(mocks.finish).toHaveBeenCalledWith(null);
  });

  it("preserves the last attempt across a time limit without starving later users", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(0);
    mocks.sync.mockImplementation(async (id: string) => {
      if (id === "a") {
        now.mockReturnValue(300_000);
        throw new Error("unavailable");
      }
    });
    expect(await run()).toEqual({
      processed: 0,
      failed: 0,
      retried: 0,
      hasMore: true,
    });
    expect(mocks.finish).toHaveBeenCalledWith("retry:a");
    const query = batch("retry:a");
    expect(await run()).toEqual({
      processed: 1,
      failed: 1,
      retried: 1,
      hasMore: false,
    });
    expect(query.gte).toHaveBeenCalledWith("user_id", "a");
    expect(mocks.sync.mock.calls.map(([id]) => id)).toEqual(["a", "a", "b"]);
    expect(mocks.finish).toHaveBeenLastCalledWith(null);
  });

  it("does not take a retry away from the next user if the pending row disappeared", async () => {
    batch("retry:a", ["b"]);
    mocks.sync.mockRejectedValueOnce(new Error("temporary"));
    expect(await run()).toEqual({
      processed: 1,
      failed: 0,
      retried: 1,
      hasMore: false,
    });
  });
});
