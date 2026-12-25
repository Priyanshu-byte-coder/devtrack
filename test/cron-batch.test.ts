import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  update: vi.fn(),
  eqName: vi.fn(),
  eqToken: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: { rpc: mocks.rpc, from: mocks.from },
}));

import { claimCronBatch } from "@/lib/cron-batch";

describe("claimCronBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ update: mocks.update });
    mocks.update.mockReturnValue({ eq: mocks.eqName });
    mocks.eqName.mockReturnValue({ eq: mocks.eqToken });
    mocks.eqToken.mockReturnValue({
      select: () => ({ maybeSingle: async () => ({ data: { name: "job" }, error: null }) }),
    });
  });

  it("claims the job by name with a fresh lease token", async () => {
    mocks.rpc.mockResolvedValue({ data: { cursor: "abc" }, error: null });

    await claimCronBatch("gamification");

    expect(mocks.rpc).toHaveBeenCalledWith("claim_cron_job", {
      p_name: "gamification",
      p_token: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it("returns null when another run already holds the lease", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });

    await expect(claimCronBatch("gamification")).resolves.toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("throws a generic error when the claim RPC fails", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: "connection refused to db.internal" },
    });

    await expect(claimCronBatch("gamification")).rejects.toThrow(
      "Cron state unavailable"
    );
  });

  it("exposes the saved cursor, including a null first-run cursor", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { cursor: "page-7" },
      error: null,
    });
    expect((await claimCronBatch("goals-sync"))?.cursor).toBe("page-7");

    mocks.rpc.mockResolvedValueOnce({ data: { cursor: null }, error: null });
    expect((await claimCronBatch("goals-sync"))?.cursor).toBeNull();
  });

  it("finish() saves the cursor and releases the lease it claimed", async () => {
    mocks.rpc.mockResolvedValue({ data: { cursor: null }, error: null });
    const batch = await claimCronBatch("open-source");
    const token = mocks.rpc.mock.calls[0][1].p_token;

    await batch!.finish("page-8");

    expect(mocks.from).toHaveBeenCalledWith("cron_jobs");
    expect(mocks.update).toHaveBeenCalledWith({
      cursor: "page-8",
      lease_until: null,
      lease_token: null,
      updated_at: expect.any(String),
    });
    expect(mocks.eqName).toHaveBeenCalledWith("name", "open-source");
    // Scoped to our token so a run whose lease expired cannot clobber a newer one.
    expect(mocks.eqToken).toHaveBeenCalledWith("lease_token", token);
  });

  it("rejects an expired lease without overwriting the new owner's cursor", async () => {
    mocks.rpc.mockResolvedValue({ data: { cursor: "old" }, error: null });
    const batch = await claimCronBatch("open-source");
    mocks.eqToken.mockReturnValue({
      select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
    });
    await expect(batch!.finish("stale")).rejects.toThrow("Cron cursor could not be saved");
  });

  it("finish() throws when the cursor cannot be saved", async () => {
    mocks.rpc.mockResolvedValue({ data: { cursor: null }, error: null });
    mocks.eqToken.mockReturnValue({
      select: () => ({ maybeSingle: async () => ({ data: null, error: { message: "write failed" } }) }),
    });
    const batch = await claimCronBatch("open-source");

    await expect(batch!.finish(null)).rejects.toThrow(
      "Cron cursor could not be saved"
    );
  });
});
