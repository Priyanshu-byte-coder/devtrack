import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  emptyCheckpoint,
  type SyncCheckpoint,
} from "@/lib/github-incremental-sync";

/**
 * Supabase persistence for incremental sync checkpoints (issue #4008,
 * step 2). The sync core stays pure; this file only reads and writes the
 * checkpoint row for one user/repository pair.
 */

interface CheckpointRow {
  cursor: string | null;
  etag: string | null;
  last_synced_at: string | null;
}

/** The slice of the Supabase client this module uses, so tests can fake it. */
export interface CheckpointClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        eq(column: string, value: string): {
          eq(column: string, value: string): {
            maybeSingle(): Promise<{
              data: CheckpointRow | null;
              error: { message: string } | null;
            }>;
          };
        };
      };
    };
    upsert(row: Record<string, unknown>): Promise<{
      error: { message: string } | null;
    }>;
  };
}

const defaultClient = supabaseAdmin as unknown as CheckpointClient;

export async function loadCheckpoint(
  userId: string,
  owner: string,
  repo: string,
  client: CheckpointClient = defaultClient
): Promise<SyncCheckpoint> {
  const { data, error } = await client
    .from("github_sync_checkpoints")
    .select("cursor, etag, last_synced_at")
    .eq("user_id", userId)
    .eq("owner", owner)
    .eq("repo", repo)
    .maybeSingle();
  if (error) throw new Error(`Sync checkpoint could not be loaded: ${error.message}`);
  if (!data) return { ...emptyCheckpoint };
  return {
    cursor: data.cursor,
    etag: data.etag,
    lastSyncedAt: data.last_synced_at,
  };
}

export async function saveCheckpoint(
  userId: string,
  owner: string,
  repo: string,
  checkpoint: SyncCheckpoint,
  client: CheckpointClient = defaultClient
): Promise<void> {
  const { error } = await client.from("github_sync_checkpoints").upsert({
    user_id: userId,
    owner,
    repo,
    cursor: checkpoint.cursor,
    etag: checkpoint.etag,
    last_synced_at: checkpoint.lastSyncedAt,
  });
  if (error) throw new Error(`Sync checkpoint could not be saved: ${error.message}`);
}