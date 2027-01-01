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
 * other shape are skipped instead of returned.
 */
export function extractJson<T = unknown>(
  raw: string,
  options: { expect?: "object" | "array" } = {}
): T | null {
  return scanJson(raw, options.expect, (value) => value as T, true);
}

/** Choose the first matching object, including answers wrapped in arrays. */
export function extractValidatedObject<T>(
  raw: string,
  validate: (record: Record<string, unknown>) => T | null
): T | null {
  return scanJson(
    raw,
    "object",
    (value) => validate(value as Record<string, unknown>),
    false
  );
}

function scanJson<T>(
  raw: string,
  expected: "array" | "object" | undefined,
  validate: (value: object) => T | null,
  skipWrongShapeWhole: boolean
): T | null {
  // Code fences are not stripped: the scan below already skips any text
  // around the JSON, and removing fences everywhere also erased them from
  // inside string values, changing what the model wrote.
  const text = raw.trim();
  const whole = tryParse(text, expected);
  if (whole !== undefined) return validate(whole);

  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "{" && text[start] !== "[") continue;
    const end = findClosingIndex(text, start);
    if (end === -1) continue;
    const candidate = tryParse(text.slice(start, end + 1));
    if (candidate === undefined) continue;
    if (
      (expected === "object" && Array.isArray(candidate)) ||
      (expected === "array" && !Array.isArray(candidate))
    ) {
      // Plain extractJson skips a parseable value of the wrong shape
      // whole, so a nested fragment of it is not mistaken for the
      // answer. A validated caller still sees it instead (for example
      // an array-wrapped [{...}] answer), and its validator rejects
      // fragments that do not match.
      if (skipWrongShapeWhole) {
        start = end;
        continue;
      }
    }
    const result = validate(candidate);
    if (result !== null) return result;
    // A rejected example may itself contain a convincing answer. Only
    // consider subsequent standalone values, never the example's children.
    start = end;
  }
  return null;
}

/**
 * Parses text as a JSON object or array, or only the requested one of those;
 * undefined for anything else.
 */
function tryParse(
  text: string,
  expected?: "object" | "array"
): object | undefined {
  const value =
    parseJson(text) ??
    parseJson(stripTrailingCommas(text)) ??
    parseJson(escapeStringControlChars(stripTrailingCommas(text)));
  if (typeof value !== "object" || value === null) return undefined;
  if (expected && Array.isArray(value) !== (expected === "array")) {
    return undefined;
  }
  return value;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Models also leave trailing commas behind ("{"a": 1,}"), which strict JSON
 * rejects. Removes only commas that sit before a closing bracket outside
 * string literals, so a tip like "a, } b" is kept exactly as written.
 * Anything else malformed is left for the parser to reject.
 */
function stripTrailingCommas(text: string): string {
  let out = "";
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") {
        if (i + 1 < text.length) out += text[++i];
      } else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === ",") {
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next])) next++;
      if (text[next] === "}" || text[next] === "]") continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Models also write literal line breaks and tabs inside string values
 * ("{"summary": "line one<newline>line two"}"), which strict JSON rejects
 * because control characters must be escaped. Escapes only the ones inside
 * string literals, so the parsed value holds exactly the characters the
 * model wrote and whitespace between tokens is untouched. Anything else
 * malformed is left for the parser to reject.
 */
function escapeStringControlChars(text: string): string {
  let out = "";
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") {
        out += ch;
        if (i + 1 < text.length) out += text[++i];
        continue;
      }
      if (ch === '"') inString = false;
      else if (ch < " ") {
        out +=
          ch === "\n"
            ? "\\n"
            : ch === "\r"
              ? "\\r"
              : ch === "\t"
                ? "\\t"
                : ch === "\b"
                  ? "\\b"
                  : ch === "\f"
                    ? "\\f"
                    : `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
        continue;
      }
    } else if (ch === '"') inString = true;
    out += ch;
  }
  return out;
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
