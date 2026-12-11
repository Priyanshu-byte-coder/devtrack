// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  saved: vi.fn(),
  refresh: vi.fn(),
  fresh: new Set<string>(),
}));

vi.mock("@/lib/cron-batch", () => ({ claimCronBatch: mocks.claim }));
vi.mock("@/lib/leaderboard", () => ({
  LEADERBOARD_PERIODS: ["all", "month", "week"],
  savedLeaderboard: mocks.saved,
  refreshLeaderboardCache: mocks.refresh,
  isFresh: (board: { period: string }) => mocks.fresh.has(board.period),
}));

const SECRET = "test-cron-secret";
const call = async () => {
  const { GET } = await import("@/app/api/cron/leaderboard-refresh/route");
  return GET(
    new Request("http://localhost/api/cron/leaderboard-refresh", {
      headers: { Authorization: `Bearer ${SECRET}` },
    })
  );
};

describe("GET /api/cron/leaderboard-refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = SECRET;
    mocks.fresh = new Set();
    mocks.claim.mockResolvedValue({ cursor: null, finish: mocks.finish });
    mocks.saved.mockImplementation(async (period: string) => ({ period }));
    mocks.refresh.mockResolvedValue({});
  });

  it("rejects calls without the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/leaderboard-refresh/route");
    const res = await GET(
      new Request("http://localhost/api/cron/leaderboard-refresh")
    );
    expect(res.status).toBe(401);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("rebuilds one stale board per call and asks to be called again", async () => {
    mocks.fresh = new Set(["all"]);
    const res = await call();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.refresh).toHaveBeenCalledWith({ period: "month" });
    expect(await res.json()).toEqual({ refreshed: "month", hasMore: true });
    expect(mocks.finish).toHaveBeenCalledWith(null);
  });

  it("rebuilds a board that was never saved", async () => {
    mocks.fresh = new Set(["all", "month"]);
    mocks.saved.mockImplementation(async (period: string) =>
      period === "week" ? null : { period }
    );
    const res = await call();
    expect(mocks.refresh).toHaveBeenCalledWith({ period: "week" });
    expect(await res.json()).toEqual({ refreshed: "week", hasMore: false });
  });

  it("does nothing when every board is fresh", async () => {
    mocks.fresh = new Set(["all", "month", "week"]);
    const res = await call();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ refreshed: null, hasMore: false });
  });

  it("reports a failed build without releasing the lease", async () => {
    mocks.refresh.mockRejectedValue(new Error("github down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("github down");
    expect(mocks.finish).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("skips when another run holds the lease", async () => {
    mocks.claim.mockResolvedValue(null);
    const res = await call();
    expect(await res.json()).toMatchObject({ skipped: true });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
