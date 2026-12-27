import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  update: vi.fn(),
  eqName: vi.fn(),
  eqToken: vi.fn(),
  select: vi.fn(),
  maybeSingle: vi.fn(),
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
    mocks.eqToken.mockReturnValue({ select: mocks.select });
    mocks.select.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.maybeSingle.mockResolvedValue({
      data: { name: "open-source" },
      error: null,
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
    // The updated row is requested so a zero-row update is detectable.
    expect(mocks.select).toHaveBeenCalledWith("name");
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
  });

  it("finish() throws when the cursor cannot be saved", async () => {
    mocks.rpc.mockResolvedValue({ data: { cursor: null }, error: null });
    mocks.maybeSingle.mockResolvedValue({
      data: null,
      error: { message: "write failed" },
    });
    const batch = await claimCronBatch("open-source");

    await expect(batch!.finish(null)).rejects.toThrow(
      "Cron cursor could not be saved"
    );
  });

  it("finish() fails explicitly when a newer claim took the lease", async () => {
    // Two successive claims: the first lease expires and a second worker
    // claims the same job with a different token.
    mocks.rpc.mockResolvedValue({ data: { cursor: "page-7" }, error: null });
    const first = await claimCronBatch("open-source");
    const firstToken = mocks.rpc.mock.calls[0][1].p_token;
    const second = await claimCronBatch("open-source");
    const secondToken = mocks.rpc.mock.calls[1][1].p_token;
    expect(secondToken).not.toBe(firstToken);

    // The first worker's token no longer matches, so its update touches
    // zero rows. PostgREST reports that as success with no returned row;
    // finish() must not claim the cursor was saved.
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(first!.finish("page-8")).rejects.toThrow(
      "Cron lease was lost before the cursor could be saved"
    );
    expect(mocks.eqToken).toHaveBeenLastCalledWith(
      "lease_token",
      firstToken
    );

    // The newer worker still owns the lease and can save its cursor.
    mocks.maybeSingle.mockResolvedValueOnce({
      data: { name: "open-source" },
      error: null,
    });
    await expect(second!.finish("page-9")).resolves.toBeUndefined();
    expect(mocks.eqToken).toHaveBeenLastCalledWith(
      "lease_token",
      secondToken
    );
    expect(mocks.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "page-9" })
    );
  });
});
