/**
 * Helpers for reading Groq (OpenAI-compatible) chat completions.
 *
 * Kept out of `groq.ts` so route tests that mock the Groq client still run
 * the real parsing.
 */

/**
 * Completions written by a fallback model only because the preferred one was
 * rate limited, failing or unreachable at that moment. groqChatCompletion
 * marks them; callers read the mark with isTemporaryFallback(). A WeakSet
 * leaves the Response itself untouched.
 */
const temporaryFallbacks = new WeakSet<object>();

/** Marks `value` as produced by a stand-in model during a temporary failure. */
export function markTemporaryFallback<T extends object>(value: T): T {
  temporaryFallbacks.add(value);
  return value;
}

/**
 * True when a stand-in model wrote this reply (or a resume built from one)
 * because the preferred model was rate limited (429), failing (5xx) or
 * unreachable. Store such a reply only briefly (see keepBriefly() in
 * ai-cache.ts): kept for the usual 24 hours–7 days, it would still be served
 * long after the preferred model is back. A fallback from a retired or
 * blocked model is not marked, since that model isn't coming back.
 */
export function isTemporaryFallback(value: object | null | undefined): boolean {
  return value != null && temporaryFallbacks.has(value);
}

export interface GroqReply {
  content: string;
  /** Groq stopped at max_tokens (`finish_reason: "length"`). */
  truncated: boolean;
}

/**
 * Reads the first choice of a completion. Logs a warning when the reply was
 * cut off at max_tokens, so it isn't mistaken for a parsing bug.
 */
export function readGroqReply(data: unknown, feature: string): GroqReply {
  const choices = isRecord(data) ? data.choices : undefined;
  const firstChoice: unknown = Array.isArray(choices) ? choices[0] : undefined;
  const choice = isRecord(firstChoice) ? firstChoice : undefined;
  const message = choice?.message;
  const content = isRecord(message) ? message.content : undefined;

  const reply = {
    content: typeof content === "string" ? content : "",
    truncated: choice?.finish_reason === "length",
  };
  if (reply.truncated) {
    console.warn(`[groq] ${feature} reply was cut off at max_tokens`);
  }
  return reply;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Returns the reply as display text. A reply that was cut off keeps only its
 * complete sentences, so users never see (or cache) half a sentence.
 * Returns "" when nothing usable is left.
 */
export function readGroqText(data: unknown, feature: string): string {
  const { content, truncated } = readGroqReply(data, feature);
  return truncated ? keepCompleteSentences(content) : content.trim();
}

/**
 * Drops an unfinished last sentence. A sentence ends at `.`, `!`, `?`,
 * Devanagari danda (`।`, `॥`), or an ellipsis (`…`) (optionally followed by
 * closing quotes, brackets or Markdown emphasis closers) before whitespace or the end of the text. A
 * decimal such as "1.6" and the full stop in common abbreviations (e.g.
 * `e.g.`, `i.e.`, `Dr.`) do not end a sentence. Nor does a dotted initialism
 * such as `a.m.` or `U.S.` when the text goes on in lowercase.
 *
 * Markdown replies also end blocks without a full stop: a heading, list item
 * or table row is complete once its line ends, and so is any line followed
 * by a blank line. Those are kept too, so a cut-off list keeps its finished
 * items. A trailing heading or bare list marker that nothing follows, and a
 * code block that never closes, are dropped.
 */
export function keepCompleteSentences(text: string): string {
  const lines = text.split("\n");
  let end = 0;
  let lineStart = 0;
  let openFence: string | undefined;

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/\r$/, "");
    const offset = lineStart;
    const lineEnd = offset + line.length;
    lineStart += rawLine.length + 1;

    const fence = FENCE_LINE.exec(line);
    if (openFence) {
      if (
        fence &&
        fence[1][0] === openFence[0] &&
        fence[1].length >= openFence.length &&
        /^[ \t]*$/.test(fence[2])
      ) {
        openFence = undefined;
        end = lineEnd;
      }
      continue;
    }
    if (fence && (fence[1][0] === "~" || !fence[2].includes("`"))) {
      openFence = fence[1];
      continue;
    }

    for (const match of line.matchAll(SENTENCE_END)) {
      if (isAbbreviationEnd(line, match.index)) continue;
      end = offset + match.index + match[0].length;
    }

    // Only newline-terminated prose can count as a complete Markdown line.
    const followedByBlankLine =
      index + 2 < lines.length && /^[ \t]*\r?$/.test(lines[index + 1]);
    if (
      index < lines.length - 1 &&
      (BLOCK_LINE.test(line) || followedByBlankLine)
    ) {
      end = lineEnd;
    }
  }

  return tidyCutOff(text.slice(0, end));
}

const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

const SENTENCE_END = /[.!?।॥…]["'”’)\]*_`~]*(?=\s|$)/g;

/** A markdown heading, list item or table row. */
const BLOCK_LINE = /^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/;

/** A blank line, a heading, or a list marker with no item text after it. */
const DANGLING_LINE = /^\s*(?:#{1,6}\s.*|[-*+]|\d+[.)])?\s*$/;

/** True when a period closes a common abbreviation, not a sentence. */
function isAbbreviationEnd(line: string, index: number): boolean {
  if (line[index] !== ".") return false;
  const before = line.slice(0, index);
  // e.g. / i.e. — the matched dot is the second one (after g/e).
  if (/[Ee]\.[Gg]$/.test(before) || /[Ii]\.[Ee]$/.test(before)) return true;
  // Dotted initialisms such as a.m., p.m. or U.S.: the matched dot closes the
  // last letter. They end a sentence only when a new sentence follows, so
  // "at 9 a.m. on weekdays" keeps going while "in the U.S. The rest" stops.
  if (DOTTED_INITIALISM.test(before)) {
    return CONTINUES_LOWERCASE.test(line.slice(index + 1));
  }
  const word = before.match(/([A-Za-z]+)$/)?.[1];
  if (!word) return false;
  if (/^(?:Mr|Mrs|Ms|Dr|Prof)$/.test(word)) return true;
  return /^(?:vs|cf|approx|incl)$/i.test(word);
}

/** Text that ends in a dotted initialism without its last dot: "a.m", "U.S". */
const DOTTED_INITIALISM = /(?:^|[^A-Za-z.])(?:[A-Za-z]\.)+[A-Za-z]$/;

/**
 * After the dot: optional closing quotes, brackets or Markdown markers,
 * whitespace, then a lowercase word or a digit, which may sit inside an
 * opening bracket or quote.
 */
const CONTINUES_LOWERCASE = /^["'”’)\]*_`~]*\s+[(\["'“‘]*[a-z0-9]/;

/** Remove trailing headings, bare list markers and blank lines. */
function tidyCutOff(kept: string): string {
  const lines = kept.trimEnd().split("\n");

  while (lines.length > 0 && DANGLING_LINE.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n").trim();
}
