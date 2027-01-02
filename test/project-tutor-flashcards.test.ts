import { describe, expect, it } from "vitest";
import {
  currentCard,
  isRoundOver,
  MAX_FLASHCARDS,
  parseFlashcards,
  reviewReducer,
  startReview,
  type ReviewAction,
  type ReviewSession,
} from "@/lib/project-tutor-flashcards";

const CONTEXT = `Project: demo
Description: A CLI that syncs Markdown notes to a static site
Tech Stack: TypeScript
README (excerpt):
# Demo
Notes are parsed with remark and written to the out/ folder.
Key files:
--- src/sync.ts ---
export async function syncNotes(dir: string) {
  const files = await readdir(dir);
}`;

function card(question: string, excerpt: string, answer = "An answer.") {
  return { question, answer, excerpt };
}

function reply(cards: unknown) {
  return JSON.stringify({ cards });
}

describe("parseFlashcards", () => {
  it("keeps cards whose excerpt is in the context", () => {
    const deck = parseFlashcards(
      reply([
        card(
          "How are notes parsed?",
          "Notes are parsed with remark and written to the out/ folder."
        ),
        card("What does syncNotes take?", "export async function syncNotes"),
      ]),
      CONTEXT
    );

    expect(deck).toEqual({
      cards: [
        {
          question: "How are notes parsed?",
          answer: "An answer.",
          excerpt:
            "Notes are parsed with remark and written to the out/ folder.",
        },
        {
          question: "What does syncNotes take?",
          answer: "An answer.",
          excerpt: "export async function syncNotes",
        },
      ],
    });
  });

  it("drops cards whose excerpt cannot be found in the context", () => {
    const deck = parseFlashcards(
      reply([
        card("Which database?", "Data is stored in PostgreSQL via Prisma."),
        card("How are notes parsed?", "parsed with remark"),
      ]),
      CONTEXT
    );

    expect(deck?.cards.map((c) => c.question)).toEqual([
      "How are notes parsed?",
    ]);
  });

  it("matches excerpts regardless of case, spacing and line breaks", () => {
    const deck = parseFlashcards(
      reply([
        card(
          "What does syncNotes read?",
          "export async function SYNCNOTES(dir: string) {   const files"
        ),
      ]),
      CONTEXT
    );

    expect(deck?.cards).toHaveLength(1);
  });

  it("ignores quotation marks and ellipses around an excerpt", () => {
    const deck = parseFlashcards(
      reply([
        card("Where is output written?", '"...written to the out/ folder."'),
        card("Which parser?", "\u201Cparsed with remark\u2026\u201D"),
      ]),
      CONTEXT
    );

    expect(deck?.cards.map((c) => c.excerpt)).toEqual([
      "written to the out/ folder.",
      "parsed with remark",
    ]);
  });

  it("does not accept an excerpt stitched together from separate passages", () => {
    const deck = parseFlashcards(
      reply([
        card("Stitched", "Notes are parsed with remark ... syncNotes(dir"),
      ]),
      CONTEXT
    );

    expect(deck).toEqual({ cards: [] });
  });

  it("rejects excerpts too short to prove anything", () => {
    const deck = parseFlashcards(
      reply([card("Which language?", "TypeScript")]),
      CONTEXT
    );

    expect(deck).toEqual({ cards: [] });
  });

  it("drops cards with missing, empty, non-string or over-long fields", () => {
    const excerpt = "parsed with remark";
    const deck = parseFlashcards(
      reply([
        { question: "No answer", excerpt },
        { question: "  ", answer: "Blank question", excerpt },
        { question: "Number answer", answer: 42, excerpt },
        { question: "Too long", answer: "x".repeat(501), excerpt },
        { question: "No excerpt", answer: "A" },
        "not a card",
        null,
        ["array"],
        card("Valid", excerpt),
      ]),
      CONTEXT
    );

    expect(deck?.cards.map((c) => c.question)).toEqual(["Valid"]);
  });

  it("drops repeated questions and keeps at most five cards", () => {
    const excerpt = "parsed with remark";
    const deck = parseFlashcards(
      reply([
        card("Q1", excerpt),
        card("q1 ", excerpt),
        card("Q2", excerpt),
        card("Q3", excerpt),
        card("Q4", excerpt),
        card("Q5", excerpt),
        card("Q6", excerpt),
      ]),
      CONTEXT
    );

    expect(deck?.cards.map((c) => c.question)).toEqual([
      "Q1",
      "Q2",
      "Q3",
      "Q4",
      "Q5",
    ]);
    expect(deck?.cards).toHaveLength(MAX_FLASHCARDS);
  });

  it("reads the JSON out of prose and code fences", () => {
    const deck = parseFlashcards(
      'Here are your cards:\n```json\n{"cards":[{"question":"Q","answer":"A","excerpt":"parsed with remark"}]}\n```',
      CONTEXT
    );

    expect(deck?.cards).toHaveLength(1);
  });

  it("returns an empty deck when the model found no evidence", () => {
    expect(parseFlashcards('{"cards": []}', CONTEXT)).toEqual({ cards: [] });
  });

  it.each([
    ["not JSON", "I could not find enough information."],
    ["the wrong shape", '{"flashcards": []}'],
    ["cards that aren't a list", '{"cards": "none"}'],
    ["a cut-off reply", '{"cards": [{"question": "Q", "answer": "A", "exc'],
  ])("returns null for %s", (_, raw) => {
    expect(parseFlashcards(raw, CONTEXT)).toBeNull();
  });
});

describe("review session", () => {
  function run(session: ReviewSession, ...actions: ReviewAction[]) {
    return actions.reduce(reviewReducer, session);
  }
  const reveal: ReviewAction = { type: "reveal" };
  const got: ReviewAction = { type: "mark", result: "got" };
  const again: ReviewAction = { type: "mark", result: "again" };

  it("starts on the first card, answer hidden", () => {
    const session = startReview(3);

    expect(session.queue).toEqual([0, 1, 2]);
    expect(currentCard(session)).toBe(0);
    expect(session.revealed).toBe(false);
    expect(session.round).toBe(1);
  });

  it("never starts with more cards than a deck can hold", () => {
    expect(startReview(9).queue).toHaveLength(MAX_FLASHCARDS);
    expect(isRoundOver(startReview(0))).toBe(true);
  });

  it("reveals, then moves on when a card is marked", () => {
    const revealed = run(startReview(2), reveal);
    expect(revealed.revealed).toBe(true);

    const next = run(revealed, got);
    expect(currentCard(next)).toBe(1);
    expect(next.revealed).toBe(false);
  });

  it("ignores a mark before the answer is shown", () => {
    const session = startReview(2);
    expect(run(session, got)).toBe(session);
    expect(run(session, again)).toBe(session);
  });

  it("replays only the cards marked for review, then ends", () => {
    let session = run(
      startReview(3),
      reveal,
      again,
      reveal,
      got,
      reveal,
      again
    );
    expect(isRoundOver(session)).toBe(true);
    expect(session.missed).toEqual([0, 2]);

    session = run(session, { type: "replayMissed" });
    expect(session.round).toBe(2);
    expect(session.queue).toEqual([0, 2]);
    expect(currentCard(session)).toBe(0);
    expect(session.missed).toEqual([]);

    session = run(session, reveal, got, reveal, again);
    expect(session.missed).toEqual([2]);

    session = run(session, { type: "replayMissed" }, reveal, got);
    expect(session.round).toBe(3);
    expect(isRoundOver(session)).toBe(true);
    expect(session.missed).toEqual([]);
    // Nothing left to replay.
    expect(run(session, { type: "replayMissed" })).toBe(session);
  });

  it("does not replay before the round is over", () => {
    const session = run(startReview(2), reveal, again);
    expect(run(session, { type: "replayMissed" })).toBe(session);
  });

  it("starts over with the whole deck", () => {
    const session = run(startReview(2), reveal, again, reveal, again, {
      type: "restart",
      deckSize: 2,
    });

    expect(session).toEqual(startReview(2));
  });
});
