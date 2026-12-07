/**
 * Helpers for reading Groq (OpenAI-compatible) chat completions.
 *
 * Kept out of `groq.ts` so route tests that mock the Groq client still run
 * the real parsing.
 */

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

  const finishReason = choice?.finish_reason;
  if (finishReason === "content_filter") {
    console.warn(`[groq] ${feature} reply was blocked by content_filter`);
    return { content: "", truncated: false };
  }

  const reply = {
    content: choice?.message?.content ?? "",
    truncated: finishReason === "length",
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

function fenceSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let openStart: number | null = null;
  let offset = 0;
  for (const line of text.split("\n")) {
    if (/^[ \t]*```/.test(line)) {
      if (openStart === null) {
        openStart = offset;
      } else {
        spans.push([openStart, offset + line.length]);
        openStart = null;
      }
    }
    offset += line.length + 1;
  }
  if (openStart !== null) {
    spans.push([openStart, text.length]);
  }
  return spans;
}

function insideFence(spans: Array<[number, number]>, index: number): boolean {
  return spans.some(([start, end]) => index >= start && index <= end);
}

/**
 * Drops an unfinished last sentence. A sentence ends at `.`, `!`, `?`, or
 * Devanagari danda (`।`, `॥`) (optionally followed by closing quotes or
 * brackets) before whitespace or the end of the text, so a decimal such as
 * "1.6" doesn't end one. Skips numbered list markers (`2.`), Latin
 * abbreviations (`e.g.`, `i.e.`), and text inside markdown code fences.
 */
export function keepCompleteSentences(text: string): string {
  const fences = fenceSpans(text);
  let end = 0;
  for (const match of text.matchAll(/[.!?।॥]["'”’)\]]*(?=\s|$)/g)) {
    if (insideFence(fences, match.index)) continue;
    if (text[match.index] === ".") {
      const lineStart = text.lastIndexOf("\n", match.index) + 1;
      const lineUpToDot = text.slice(lineStart, match.index + 1);
      if (/^[ \t]*\d+\.$/.test(lineUpToDot)) continue;
      const prefix = text.slice(0, match.index + 1);
      if (/(?:^|[\s(\["'“‘])(?:e\.g|i\.e)\.$/i.test(prefix)) continue;
    }
    end = match.index + match[0].length;
  }
  return text.slice(0, end).trim();
}
