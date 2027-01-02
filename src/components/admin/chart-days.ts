type Value = string | number | null;
export type DayRow = Record<string, Value>;

const DAY_MS = 86_400_000;

/**
 * Adds an empty row for each missing day, `step` days apart. Without them the
 * axis closes the gap and the line runs straight through it.
 */
export function withGaps(data: readonly DayRow[], step = 1): DayRow[] {
  const rows: DayRow[] = [];
  let expected = Infinity;
  for (const row of data) {
    const at = Date.parse(String(row.day));
    for (; expected < at; expected += step * DAY_MS)
      rows.push({ day: new Date(expected).toISOString().slice(0, 10) });
    rows.push(row);
    expected = at + step * DAY_MS;
  }
  return rows;
}

/** A point without neighbours has no line, so it needs a dot to be seen. */
export const isAlone = (rows: readonly DayRow[], i: number, key: string) =>
  rows[i]?.[key] != null &&
  rows[i - 1]?.[key] == null &&
  rows[i + 1]?.[key] == null;
