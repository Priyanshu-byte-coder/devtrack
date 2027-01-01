import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { GET } from "@/app/api/cron/open-source/route";
import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { syncAllMembersOpenSourceContributions } from "@/lib/open-source-contributions";

vi.mock("@/lib/cron-auth", () => ({ validateCronRequest: vi.fn() }));
vi.mock("@/lib/cron-batch", () => ({ claimCronBatch: vi.fn() }));
vi.mock("@/lib/open-source-contributions", () => ({
  syncAllMembersOpenSourceContributions: vi.fn(),
}));

const req = () => new Request("http://localhost:3000/api/cron/open-source");
const finish = vi.fn();

describe("GET /api/cron/open-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validateCronRequest).mockReturnValue(null);
    vi.mocked(claimCronBatch).mockResolvedValue({
      cursor: "user-25",
      finish,
    } as never);
  });

  it("rejects requests without the cron secret", async () => {
    vi.mocked(validateCronRequest).mockReturnValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    expect((await GET(req())).status).toBe(401);
    expect(syncAllMembersOpenSourceContributions).not.toHaveBeenCalled();
  });

  it("continues from the saved cursor and asks to be called again while members remain", async () => {
    vi.mocked(syncAllMembersOpenSourceContributions).mockResolvedValue({
      syncedUsers: 25,
      failedUsers: 0,
      nextCursor: "user-50",
    });
    const res = await GET(req());
    const body = await res.json();
    expect(
      vi.mocked(syncAllMembersOpenSourceContributions).mock.calls[0][2]
    ).toBe("user-25");
    expect(finish).toHaveBeenCalledWith("user-50");
    expect(body).toMatchObject({ syncedUsers: 25, hasMore: true });
  });

  describe("when GitHub rate-limits the sync", () => {
    const now = Date.parse("2026-12-30T00:40:00.000Z");
    const limited = async (
      secondsToReset: number | null,
      nextCursor: string | null = "user-27"
    ) => {
      vi.mocked(syncAllMembersOpenSourceContributions).mockResolvedValue({
        syncedUsers: 2,
        failedUsers: 0,
        nextCursor,
        rateLimited: true,
        ...(secondsToReset === null
          ? {}
          : {
              rateLimitResetAt: new Date(
                now + secondsToReset * 1000
              ).toISOString(),
            }),
      });
      return (await GET(req())).json();
    };

    beforeEach(() => {
      vi.useFakeTimers({ now, toFake: ["Date"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("asks to be called again once a short limit has reset", async () => {
      const body = await limited(40);
      expect(finish).toHaveBeenCalledWith("user-27");
      expect(body).toMatchObject({ hasMore: true, retryAfterSeconds: 42 });
    });

    it("still waits a moment when the limit has just reset", async () => {
      expect(await limited(-5)).toMatchObject({
        hasMore: true,
        retryAfterSeconds: 1,
      });
    });

    it("continues when the first member of a pass hits the limit", async () => {
      // A null cursor usually means the pass is done. Here it hasn't started.
      expect(await limited(40, null)).toMatchObject({ hasMore: true });
    });

    it.each([
      ["resets too late", 89],
      ["has no known reset time", null],
    ])("ends the run when the limit %s", async (_, secondsToReset) => {
      const body = await limited(secondsToReset);
      // The cursor is kept, so tomorrow's run starts where this one stopped.
      expect(finish).toHaveBeenCalledWith("user-27");
      expect(body.hasMore).toBe(false);
      expect(body).not.toHaveProperty("retryAfterSeconds");
    });

    it("waits up to 90 seconds", async () => {
      expect(await limited(88)).toMatchObject({ retryAfterSeconds: 90 });
    });
  });

  it("fails the call and keeps the cursor when no GitHub token is available", async () => {
    vi.mocked(syncAllMembersOpenSourceContributions).mockResolvedValue({
      syncedUsers: 0,
      failedUsers: 0,
      nextCursor: "user-25",
      noToken: true,
    });
    const res = await GET(req());
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(finish).toHaveBeenCalledWith("user-25");
    expect(body).toMatchObject({ error: expect.any(String), hasMore: false });
  });

  it("stops once the member list has been walked", async () => {
    vi.mocked(syncAllMembersOpenSourceContributions).mockResolvedValue({
      syncedUsers: 7,
      failedUsers: 0,
      nextCursor: null,
    });
    const body = await (await GET(req())).json();
    expect(finish).toHaveBeenCalledWith(null);
    expect(body.hasMore).toBe(false);
  });

  it("skips when another run holds the batch", async () => {
    vi.mocked(claimCronBatch).mockResolvedValue(null);
    const body = await (await GET(req())).json();
    expect(body).toMatchObject({ skipped: true });
    expect(syncAllMembersOpenSourceContributions).not.toHaveBeenCalled();
  });

  it("returns 500 and releases the lease with the saved cursor when syncing throws", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    finish.mockResolvedValueOnce(undefined);
    vi.mocked(syncAllMembersOpenSourceContributions).mockRejectedValue(
      new Error("connection timeout")
    );

    const res = await GET(req());

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Open-source sync failed" });
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith("user-25");
    consoleErrSpy.mockRestore();
  });

  it("still returns 500 when releasing the lease fails after a sync error", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(syncAllMembersOpenSourceContributions).mockRejectedValue(
      new Error("connection timeout")
    );
    finish.mockRejectedValueOnce(new Error("lease update failed"));

    const res = await GET(req());

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Open-source sync failed" });
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith("user-25");
    consoleErrSpy.mockRestore();
  });

  it("does not roll back the cursor if saving the cursor fails after sync completes", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(syncAllMembersOpenSourceContributions).mockResolvedValue({
      syncedUsers: 25,
      failedUsers: 0,
      nextCursor: "user-50",
    });
    finish.mockRejectedValueOnce(new Error("Cron cursor could not be saved"));

    const res = await GET(req());

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Open-source sync failed" });
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith("user-50");
    consoleErrSpy.mockRestore();
  });
});
