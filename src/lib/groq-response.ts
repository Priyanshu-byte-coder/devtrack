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
 */
export function keepCompleteSentences(text: string): string {
  let end = 0;
  for (const match of text.matchAll(/[.!?।॥]["'”’)\]]*(?=\s|$)/g)) {
    end = match.index + match[0].length;
  }
  return text.slice(0, end).trim();
}
