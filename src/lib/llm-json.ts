/**
 * Shared parser for JSON returned by LLMs (Groq, Gemini, Anthropic).
 *
 * Prompts ask for "ONLY valid JSON", but models still regularly:
 *  - wrap the answer in ```json fences, sometimes after a sentence of prose
 *  - add a preamble ("Here is your report:") or a trailing note
 *  - put brackets/braces in that trailing note, which defeats any
 *    `lastIndexOf("}")` / greedy-regex extraction
 *  - leave trailing commas before `}` or `]`
 *
 * `parseLlmJson` handles all of these and returns `null` on failure so callers
 * can keep their existing rule-based fallbacks.
 */

export type LlmJsonShape = "object" | "array" | "any";

export interface ParseLlmJsonOptions {
  /** Which top-level JSON value the caller expects. Defaults to "any". */
  expect?: LlmJsonShape;
}

const FENCE_RE = /```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)```/;

function matchesShape(value: unknown, expect: LlmJsonShape): boolean {
  if (expect === "array") return Array.isArray(value);
  if (expect === "object") {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  return value !== null && typeof value === "object";
}

/** Removes trailing commas before `}` / `]`, ignoring commas inside strings. */
export function stripTrailingCommas(json: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
    } else if (c === ",") {
      let k = i + 1;
      while (k < json.length && /\s/.test(json[k])) k++;
      if (json[k] === "}" || json[k] === "]") continue;
    }
    out += c;
  }
  return out;
}

/**
 * Yields every balanced `{...}` / `[...]` block in `text`, in order of where
 * it starts. String-aware: brackets inside "quoted strings" (including escaped
 * quotes) are ignored. Truncated blocks are skipped.
 */
export function* balancedJsonBlocks(text: string): Generator<string> {
  for (let start = 0; start < text.length; start++) {
    const open = text[start];
    if (open !== "{" && open !== "[") continue;

    const stack: string[] = [];
    let inString = false;
    let escaped = false;

    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === "{" || c === "[") stack.push(c);
      else if (c === "}" || c === "]") {
        const top = stack.pop();
        if ((c === "}" && top !== "{") || (c === "]" && top !== "[")) break;
        if (stack.length === 0) {
          yield text.slice(start, i + 1);
          break;
        }
      }
    }
  }
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    try {
      return { ok: true, value: JSON.parse(stripTrailingCommas(text)) };
    } catch {
      return { ok: false };
    }
  }
}

/**
 * Parses JSON out of an LLM reply. Returns `null` when no JSON value of the
 * expected shape can be recovered.
 *
 * Note: the generic is not validated at runtime — callers must still check
 * the fields they read.
 */
export function parseLlmJson<T = unknown>(
  raw: unknown,
  { expect = "any" }: ParseLlmJsonOptions = {}
): T | null {
  if (raw !== null && typeof raw === "object") {
    return matchesShape(raw, expect) ? (raw as T) : null;
  }
  if (typeof raw !== "string") return null;

  let text = raw.trim();
  if (!text) return null;

  const accept = (candidate: string): T | null => {
    const result = tryParse(candidate);
    return result.ok && matchesShape(result.value, expect)
      ? (result.value as T)
      : null;
  };

  // 1. Already clean JSON.
  const direct = accept(text);
  if (direct !== null) return direct;

  // 2. Prefer the body of a fenced block, wherever it appears.
  const fence = text.match(FENCE_RE);
  if (fence) {
    text = fence[1].trim();
    const fenced = accept(text);
    if (fenced !== null) return fenced;
  }

  // 3. First balanced block of the right shape (skips "[1]" style prose).
  for (const block of balancedJsonBlocks(text)) {
    const parsed = accept(block);
    if (parsed !== null) return parsed;
  }

  return null;
}
