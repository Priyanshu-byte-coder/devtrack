/**
 * Pulls the JSON payload out of a chat model's reply.
 *
 * Prompts ask for "ONLY valid JSON", but models still wrap it in code fences,
 * open with "Here is your report:" or close with commentary. Rejecting those
 * replies throws away a good answer and silently drops the user to a fallback.
 *
 * Returns the first JSON object or array that parses, or null. A reply can
 * also hold an unrelated fragment that parses ("based on your data [1]: {…}"),
 * so a caller that knows what it needs should pass `expect`: values of the
 * other shape are skipped in full, including any nested values.
 */
export function extractJson<T = unknown>(
  raw: string,
  options: { expect?: "object" | "array" } = {}
): T | null {
  // Code fences are not stripped: the scan below already skips any text
  // around the JSON, and removing fences everywhere also erased them from
  // inside string values, changing what the model wrote.
  const text = raw.trim();
  const whole = tryParse(text);
  if (whole !== undefined) {
    return matchesShape(whole, options.expect) ? (whole as T) : null;
  }

  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "{" && text[start] !== "[") continue;
    const end = findClosingIndex(text, start);
    if (end === -1) continue;
    const candidate = tryParse(text.slice(start, end + 1));
    if (candidate === undefined) continue;
    if (matchesShape(candidate, options.expect)) return candidate as T;
    // Do not mistake nested data inside a valid, rejected value for a new
    // standalone candidate. Malformed values still allow recovery above.
    start = end;
  }
  return null;
}

function matchesShape(value: object, expected?: "object" | "array"): boolean {
  return (
    expected === undefined || Array.isArray(value) === (expected === "array")
  );
}

/** Parses a JSON object or array; undefined for anything else. */
function tryParse(text: string): object | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

/**
 * Index of the bracket that closes the one at `start`, skipping brackets
 * inside JSON strings, or -1 when it never closes or closes with the wrong
 * kind of bracket.
 */
function findClosingIndex(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}
