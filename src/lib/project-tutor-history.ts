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
function boundHistory(messages: ChatHistoryMessage[]): ChatHistoryMessage[] {
  const history = messages
    .filter((m) => m.content.trim() !== "")
    .slice(-HISTORY_TURNS)
    .map(({ role, content }) => ({
      role,
      content: content.slice(0, MAX_TURN_CHARS),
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
