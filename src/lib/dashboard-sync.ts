type Refresh = () => Promise<unknown>;

const refreshers = new Set<Refresh>();
let pending: Promise<void> | undefined;

export function registerDashboardRefresh(refresh: Refresh) {
  refreshers.add(refresh);
  return () => {
    refreshers.delete(refresh);
  };
}

export function fetchDashboardMetric(url: string, sync: boolean) {
  return sync
    ? fetch(url, { headers: { "x-devtrack-cache-bypass": "1" } })
    : fetch(url);
}

export async function waitForRefreshes<T>(
  requests: Promise<T>[]
): Promise<T[]> {
  const results = await Promise.allSettled(requests);
  return results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

export function syncDashboard(): Promise<void> {
  pending ??= waitForRefreshes(
    Array.from(refreshers, (refresh) => Promise.resolve().then(refresh))
  )
    .then(() => {})
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
