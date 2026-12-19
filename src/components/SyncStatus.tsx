import { syncStatusLabel } from "@/lib/sync-status";

interface SyncStatusProps {
  /** ISO timestamp of the last successful incremental sync, if any. */
  lastSyncedAt: string | null;
}

/**
 * Dashboard sync status (issue #4008, step 3): shows when the incremental
 * GitHub sync last completed for this user.
 */
export default function SyncStatus({ lastSyncedAt }: SyncStatusProps) {
  return (
    <p
      className="text-sm text-[var(--muted-foreground)]"
      title={lastSyncedAt ?? undefined}
    >
      {syncStatusLabel(lastSyncedAt)}
    </p>
  );
}