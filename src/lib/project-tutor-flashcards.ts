import { extractValidatedObject } from "@/lib/llm-json";

/**
 * Revision flashcards for the Project Tutor: a few short question and answer
 * pairs about one repository, each backed by an excerpt of the context the
 * model was given, so the student can check the answer against the source.
 *
 * The model's reply is validated here, on the server, against the exact
 * context string it was sent. The review session (reveal, mark, replay) is
 * pure state in the browser and never calls the model again.
 */

export const MAX_FLASHCARDS = 5;
const MAX_FLASHCARD_QUESTION_CHARS = 300;
const MAX_FLASHCARD_ANSWER_CHARS = 500;
/** Shorter than this, a quote ("TypeScript") proves too little. */
const MIN_EXCERPT_CHARS = 12;
const MAX_EXCERPT_CHARS = 300;

export interface Flashcard {
  question: string;
  answer: string;
  /** Text from the repository context that supports the answer. */
  excerpt: string;
}

export interface FlashcardDeck {
  cards: Flashcard[];
}

/** Whitespace and case differences don't make a quote any less exact. */
function normalizeForMatch(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Models like to wrap a quote in quotation marks or mark a cut with an
 * ellipsis at either end. Those are taken off before matching; an ellipsis
 * in the middle still has to appear in the context.
 */
function trimQuoteMarks(excerpt: string): string {
  return excerpt
    .trim()
    .replace(/^(?:["'`\u201C\u2018]|\.{3}|\u2026)+\s*/, "")
    .replace(/\s*(?:["'`\u201D\u2019]|\.{3}|\u2026)+$/, "")
    .trim();
}

function readText(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxChars ? text : null;
}

/**
 * Parses the model's flashcards reply against the context it was given.
 *
 * Returns null when the reply isn't the expected JSON (`{"cards": [...]}`),
 * so the caller can report an error and nothing is stored. Otherwise returns
 * the cards that hold up: each needs a non-empty question and answer within
 * their limits, and an excerpt that is found in `context` (ignoring case and
 * whitespace). Others are dropped, as are repeated questions, and at most
 * MAX_FLASHCARDS are kept. An empty list means the context had too little
 * evidence for any card.
 */
export function parseFlashcards(
  raw: string,
  context: string
): FlashcardDeck | null {
  if (typeof raw !== "string" || typeof context !== "string") return null;
  const source = normalizeForMatch(context);
  return extractValidatedObject(raw, (record) =>
    validateFlashcards(record, source)
  );
}

function validateFlashcards(
  record: Record<string, unknown>,
  source: string
): FlashcardDeck | null {
  const list = record.cards;
  if (!Array.isArray(list)) return null;

  const cards: Flashcard[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (cards.length >= MAX_FLASHCARDS) break;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const card = entry as Record<string, unknown>;
    const question = readText(card.question, MAX_FLASHCARD_QUESTION_CHARS);
    const answer = readText(card.answer, MAX_FLASHCARD_ANSWER_CHARS);
    const rawExcerpt = readText(card.excerpt, MAX_EXCERPT_CHARS);
    if (!question || !answer || !rawExcerpt) continue;

    const excerpt = trimQuoteMarks(rawExcerpt);
    const quoted = normalizeForMatch(excerpt);
    if (quoted.length < MIN_EXCERPT_CHARS || !source.includes(quoted)) continue;

    const key = normalizeForMatch(question);
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({ question, answer, excerpt });
  }
  return { cards };
}

/* ── The review session: browser state only, no model calls ── */

export type ReviewResult = "got" | "again";

export interface ReviewSession {
  /** Indexes into the deck, in the order this round shows them. */
  queue: number[];
  /** Position in `queue`; equal to its length once the round is over. */
  position: number;
  revealed: boolean;
  /** Cards marked "Review again" in this round. */
  missed: number[];
  /** 1 for the whole deck, then one more for each replay of missed cards. */
  round: number;
}

export type ReviewAction =
  | { type: "reveal" }
  | { type: "mark"; result: ReviewResult }
  | { type: "replayMissed" }
  | { type: "restart"; deckSize: number };

export function startReview(deckSize: number): ReviewSession {
  const size = Math.max(0, Math.min(Math.floor(deckSize), MAX_FLASHCARDS));
  return {
    queue: Array.from({ length: size }, (_, i) => i),
    position: 0,
    revealed: false,
    missed: [],
    round: 1,
  };
}

export function isRoundOver(session: ReviewSession): boolean {
  return session.position >= session.queue.length;
}

/** The deck index of the card on show, or null once the round is over. */
export function currentCard(session: ReviewSession): number | null {
  return isRoundOver(session) ? null : session.queue[session.position];
}

/**
 * Moves the session on. An action that doesn't fit the moment (marking a
 * card before its answer is shown, replaying when nothing was missed)
 * returns the session unchanged.
 */
export function reviewReducer(
  session: ReviewSession,
  action: ReviewAction
): ReviewSession {
  switch (action.type) {
    case "reveal":
      if (isRoundOver(session) || session.revealed) return session;
      return { ...session, revealed: true };
    case "mark": {
      const card = currentCard(session);
      if (card === null || !session.revealed) return session;
      return {
        ...session,
        position: session.position + 1,
        revealed: false,
        missed:
          action.result === "again"
            ? [...session.missed, card]
            : session.missed,
      };
    }
    case "replayMissed":
      if (!isRoundOver(session) || session.missed.length === 0) return session;
      return {
        queue: session.missed,
        position: 0,
        revealed: false,
        missed: [],
        round: session.round + 1,
      };
    case "restart":
      return startReview(action.deckSize);
  }
}
