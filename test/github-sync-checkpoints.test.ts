// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }));

import {
  loadCheckpoint,
  saveCheckpoint,
  type CheckpointClient,
} from "@/lib/github-sync-checkpoints";
import { emptyCheckpoint } from "@/lib/github-incremental-sync";

function fakeClient(row: unknown) {
  const upsert = vi.fn(async () => ({ error: null }));
  const chain = {
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: row, error: null })),
  };
  const client = {
    from: vi.fn(() => ({
      select: vi.fn(() => chain),
      upsert,
    })),
  } as unknown as CheckpointClient;
  return { client, upsert, chain };
}

describe("sync checkpoint store", () => {
  it("returns an empty checkpoint when no row exists yet", async () => {
    const { client } = fakeClient(null);
    await expect(loadCheckpoint("u1", "octo", "repo", client)).resolves.toEqual(
      emptyCheckpoint
    );
  });

  it("maps a stored row back to a checkpoint", async () => {
    const { client } = fakeClient({
      cursor: "c7",
      etag: "etag-7",
      last_synced_at: "2026-12-19T03:00:00Z",
    });
    await expect(loadCheckpoint("u1", "octo", "repo", client)).resolves.toEqual({
      cursor: "c7",
      etag: "etag-7",
      lastSyncedAt: "2026-12-19T03:00:00Z",
    });
  });

  it("upserts the checkpoint for the user/repository pair", async () => {
    const { client, upsert } = fakeClient(null);
    await saveCheckpoint(
      "u1",
      "octo",
      "repo",
      { cursor: "c8", etag: "etag-8", lastSyncedAt: "2026-12-19T04:00:00Z" },
      client
    );
    expect(upsert).toHaveBeenCalledWith({
      user_id: "u1",
      owner: "octo",
      repo: "repo",
      cursor: "c8",
      etag: "etag-8",
      last_synced_at: "2026-12-19T04:00:00Z",
    });
  });
});