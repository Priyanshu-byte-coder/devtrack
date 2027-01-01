/**
 * Bounded chat history for Project Tutor. Pure functions, safe on the client
 * and the server; both sides apply the same limits.
 */

/** Requests with more history items than this are rejected outright. */
export const MAX_HISTORY_ITEMS = 20;
/** Only the most recent turns are sent to the model. */
export const HISTORY_TURNS = 6;
export const MAX_TURN_CHARS = 1_000;
export const MAX_HISTORY_CHARS = 4_000;

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export type ChatHistoryResult =
  { ok: true; history: ChatHistoryMessage[] } | { ok: false; error: string };

/**
 * The last HISTORY_TURNS non-empty items, each cut to MAX_TURN_CHARS, with
 * the oldest dropped until the total fits MAX_HISTORY_CHARS.
 */
/** Truncate to at most maxUnits UTF-16 code units without splitting a surrogate pair. */
export function truncateUtf16(text: string, maxUnits: number): string {
  if (text.length <= maxUnits) return text;
  let end = maxUnits;
  const last = text.charCodeAt(end - 1);
  // Drop a trailing high surrogate that would be split from its low surrogate.
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  else if (last >= 0xdc00 && last <= 0xdfff) {
    const prev = text.charCodeAt(end - 2);
    // Drop an unpaired trailing low surrogate.
    if (!(prev >= 0xd800 && prev <= 0xdbff)) end -= 1;
  }
  return text.slice(0, end);
}

function boundHistory(messages: ChatHistoryMessage[]): ChatHistoryMessage[] {
  const history = messages
    .filter((m) => m.content.trim() !== "")
    .slice(-HISTORY_TURNS)
    .map(({ role, content }) => ({
      role,
      content: truncateUtf16(content, MAX_TURN_CHARS),
    }));

  let total = history.reduce((sum, m) => sum + m.content.length, 0);
  while (total > MAX_HISTORY_CHARS) {
    total -= history.shift()!.content.length;
  }
  return history;
}

/** Server side: validates client-supplied history, then bounds it. */
export function normalizeChatHistory(input: unknown): ChatHistoryResult {
  if (input === undefined) return { ok: true, history: [] };

  const invalid = { ok: false, error: "Invalid chat history" } as const;
  if (!Array.isArray(input) || input.length > MAX_HISTORY_ITEMS) return invalid;

  for (const item of input) {
    if (
      !item ||
      typeof item !== "object" ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string"
    ) {
      return invalid;
    }
  }

  return { ok: true, history: boundHistory(input as ChatHistoryMessage[]) };
}

export interface TutorChatEntry {
  role: "user" | "ai";
  text: string;
  isError?: boolean;
}

/** Client side: the history to send with the next question. */
export function toTutorHistory(
  entries: TutorChatEntry[]
): ChatHistoryMessage[] {
  return boundHistory(
    entries
      .filter((entry) => !entry.isError)
      .map((entry) => ({
        role: entry.role === "ai" ? "assistant" : "user",
        content: entry.text,
      }))
  );
}
