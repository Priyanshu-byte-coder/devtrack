/**
 * Human label for a sync checkpoint's last-synced time (issue #4008,
 * step 3). Pure function so the dashboard component stays presentational
 * and the wording is unit-tested.
 */
export function syncStatusLabel(
  lastSyncedAt: string | null,
  now: Date = new Date()
): string {
  if (!lastSyncedAt) return "Not synced yet";
  const synced = new Date(lastSyncedAt);
  if (Number.isNaN(synced.getTime())) return "Not synced yet";

  const seconds = Math.floor((now.getTime() - synced.getTime()) / 1000);
  if (seconds < 60) return "Synced just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Synced ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Synced ${days}d ago`;
}