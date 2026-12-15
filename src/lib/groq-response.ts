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
const temporaryFallbacks = new WeakSet<Response>();

/** Marks `res` as answered by a stand-in model during a temporary failure. */
export function markTemporaryFallback(res: Response): Response {
  temporaryFallbacks.add(res);
  return res;
}

/**
 * True when a stand-in model wrote this reply because the preferred model
 * was rate limited (429), failing (5xx) or unreachable. Store such a reply
 * only briefly (see keepBriefly() in ai-cache.ts): kept for the usual 7 days,
 * it would still be served long after the preferred model is back. A fallback
 * from a retired or blocked model is not marked, since that model isn't
 * coming back.
 */
export function isTemporaryFallback(res: Response): boolean {
  return temporaryFallbacks.has(res);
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
  const choice = (
    data as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null };
      }>;
    } | null
  )?.choices?.[0];

  const reply = {
    content: choice?.message?.content ?? "",
    truncated: choice?.finish_reason === "length",
  };
  if (reply.truncated) {
    console.warn(`[groq] ${feature} reply was cut off at max_tokens`);
  }
  return reply;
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
 * Drops an unfinished last sentence. A sentence ends at `.`, `!`, `?`, or
 * Devanagari danda (`।`, `॥`) (optionally followed by closing quotes or
 * brackets) before whitespace or the end of the text, so a decimal such as
 * "1.6" doesn't end one.
 *
 * Markdown replies also end blocks without a full stop: a heading, list item
 * or table row is complete once its line ends, and so is any line followed
 * by a blank line. Those are kept too, so a cut-off list keeps its finished
 * items. A trailing heading or bare list marker that nothing follows, and a
 * code block that never closes, are dropped.
 */
export function keepCompleteSentences(text: string): string {
  let end = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    end = match.index + match[0].length;
  }

  // The last line is the one that was cut off, so only lines before a
  // newline can count as finished blocks.
  let lineStart = 0;
  for (
    let newline = text.indexOf("\n");
    newline !== -1;
    newline = text.indexOf("\n", newline + 1)
  ) {
    const line = text.slice(lineStart, newline);
    if (BLOCK_LINE.test(line) || text[newline + 1] === "\n") {
      end = Math.max(end, newline);
    }
    lineStart = newline + 1;
  }

  return tidyCutOff(text.slice(0, end));
}

const SENTENCE_END = /[.!?।॥]["'”’)\]]*(?=\s|$)/g;

/** A markdown heading, list item or table row. */
const BLOCK_LINE = /^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/;

/** A blank line, a heading, or a list marker with no item text after it. */
const DANGLING_LINE = /^\s*(?:#{1,6}\s.*|[-*+]|\d+[.)])?\s*$/;

const isFence = (line: string) => line.trimStart().startsWith("```");

/**
 * Removes what only made sense with the text that was cut off: an unclosed
 * code block (from its opening fence), then any trailing heading, bare list
 * marker or blank line.
 */
function tidyCutOff(kept: string): string {
  let lines = kept.trimEnd().split("\n");

  const fences = lines.filter(isFence).length;
  if (fences % 2 === 1) {
    let open = lines.length - 1;
    while (!isFence(lines[open])) open--;
    lines = lines.slice(0, open);
  }

  while (lines.length > 0 && DANGLING_LINE.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n").trim();
}
