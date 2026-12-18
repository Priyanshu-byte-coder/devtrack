// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/cron-batch", () => ({ claimCronBatch: mocks.claim }));
vi.mock("@/lib/leaderboard-chunked-build", () => ({
  refreshStaleLeaderboards: mocks.refresh,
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
    mocks.claim.mockResolvedValue({ cursor: null, finish: mocks.finish });
  });

  it("rejects calls without the cron secret", async () => {
    const { GET } = await import("@/app/api/cron/leaderboard-refresh/route");
    const res = await GET(
      new Request("http://localhost/api/cron/leaderboard-refresh")
    );
    expect(res.status).toBe(401);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("continues from the lease's cursor within the time budget and saves the next one", async () => {
    mocks.claim.mockResolvedValue({
      cursor: "all:b1:40:1",
      finish: mocks.finish,
    });
    mocks.refresh.mockResolvedValue({
      nextCursor: "all:b1:90:2",
      refreshed: [],
      building: { period: "all", done: 90, total: 500 },
      hasMore: true,
    });
    const before = Date.now();
    const res = await call();

    const [cursor, deadline] = mocks.refresh.mock.calls[0];
    expect(cursor).toBe("all:b1:40:1");
    expect(deadline).toBeGreaterThanOrEqual(before + 20_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 20_000);
    expect(mocks.finish).toHaveBeenCalledWith("all:b1:90:2");
    expect(await res.json()).toEqual({
      refreshed: [],
      building: { period: "all", done: 90, total: 500 },
      hasMore: true,
    });
  });

  it("clears the cursor and stops once every board is fresh", async () => {
    mocks.refresh.mockResolvedValue({
      nextCursor: null,
      refreshed: ["week"],
      building: null,
      hasMore: false,
    });
    const res = await call();
    expect(mocks.finish).toHaveBeenCalledWith(null);
    expect(await res.json()).toEqual({
      refreshed: ["week"],
      building: null,
      hasMore: false,
    });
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
