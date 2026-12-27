import "server-only";
/** An export must never report a failed database read as an empty dataset. */
export function checkedExportQuery<T extends { error?: unknown }>(
  result: T
): T {
  if (result.error) throw new Error("Export data is unavailable");
  return result;
}

const HISTORY_PAGE_SIZE = 500;
// Exports are built in memory. If history exceeds this bound, fail the export
// instead of returning one that silently omits rows.
const MAX_HISTORY_ROWS = 20_000;
const MAX_HISTORY_PAGES = 100;

/** Every row of a history table, read in pages after the last id seen. */
export async function readHistory<T extends { id: string }>(
  readPage: (
    after: string | undefined,
    limit: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | undefined;

  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    // Request one row beyond the budget so an export exactly at the limit
    // can still succeed. Check for an empty page, not a short page, since
    // a self-hosted PostgREST instance can cap the size of each response.
    const limit = Math.min(
      HISTORY_PAGE_SIZE,
      MAX_HISTORY_ROWS + 1 - rows.length
    );
    const { data } = checkedExportQuery(await readPage(after, limit));
    if (!data?.length) return rows;

    const lastId = data[data.length - 1].id;
    if (lastId === after || rows.length + data.length > MAX_HISTORY_ROWS) {
      break;
    }

    rows.push(...data);
    after = lastId;
  }

  throw new Error("Export history exceeds the supported pagination budget");
}

export function descendingTimestamp(
  a: string | null,
  b: string | null
): number {
  if (a === b) return 0;
  // Match the former Postgres DESC default for a nullable timestamp.
  if (a === null) return -1;
  if (b === null) return 1;
  return Date.parse(b) - Date.parse(a);
}
