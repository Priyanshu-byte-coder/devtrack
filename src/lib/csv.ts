/**
 * Minimal CSV serialisation utilities.
 *
 * Rules applied:
 *   - Values that contain a comma, double-quote, or newline are wrapped in
 *     double-quotes.
 *   - Any double-quote inside a value is escaped by doubling it ("").
 *   - null / undefined render as an empty cell.
 *   - Numbers and booleans are coerced to string without quoting.
 *   - String values that a spreadsheet would read as a formula (starting with
 *     =, +, -, @, tab or carriage return, optionally after leading spaces,
 *     which spreadsheets strip before evaluating) get a leading single quote,
 *     so an exported cell such as `=HYPERLINK(...)` shows as text in Excel,
 *     Google Sheets or LibreOffice instead of running. Plain numeric strings
 *     such as "-5" or "+3.2" are left alone. See OWASP "CSV Injection".
 */

const FORMULA_TRIGGER = /^ *[=+\-@\t\r]/;
const NUMERIC_STRING = /^ *[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Prefix a single quote when a string value would be read as a formula. */
function neutraliseFormula(str: string): string {
  if (FORMULA_TRIGGER.test(str) && !NUMERIC_STRING.test(str)) {
    return `'${str}`;
  }
  return str;
}

/** Escape and optionally quote a single CSV cell value. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str =
    typeof value === "string" ? neutraliseFormula(value) : String(value);
  if (/[,"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialise an array of objects to CSV text.
 *
 * The column order is determined by the keys of the first row.  Subsequent
 * rows that are missing a key emit an empty cell; extra keys are ignored so
 * the header is stable.
 */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";

  const headers = Object.keys(rows[0]);
  const lines: string[] = [headers.map(csvCell).join(",")];

  for (const row of rows) {
    lines.push(headers.map((h) => csvCell(row[h])).join(","));
  }

  return lines.join("\n");
}
