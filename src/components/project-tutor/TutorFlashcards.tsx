import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  currentCard,
  isRoundOver,
  type Flashcard,
  type ReviewAction,
  type ReviewSession,
} from "@/lib/project-tutor-flashcards";

/**
 * One revision session over a deck of flashcards: show the question, reveal
 * the answer with its source excerpt, mark it, and replay the missed cards.
 * Everything here is local state; nothing calls the tutor.
 */
export default function TutorFlashcards({
  cards,
  session,
  onAction,
}: {
  cards: Flashcard[];
  session: ReviewSession;
  onAction: (action: ReviewAction) => void;
}) {
  const t = useTranslations("projectTutor.flashcards");
  const primary = useRef<HTMLButtonElement>(null);
  const index = currentCard(session);
  const card = index === null ? null : cards[index];
  const roundOver = isRoundOver(session);

  // The button that replaced the one just pressed takes the focus, so the
  // whole session can be run from the keyboard without hunting for it. On
  // opening the tab, focus stays on the tab unless it was lost with the
  // button that asked for the cards.
  const shownSession = useRef(session);
  useEffect(() => {
    const focusLost =
      !document.activeElement || document.activeElement === document.body;
    if (shownSession.current !== session || focusLost) primary.current?.focus();
    shownSession.current = session;
  }, [session]);

  if (roundOver || !card) {
    const total = session.queue.length;
    const missed = session.missed.length;
    return (
      <div className="tutor-cards">
        <p aria-live="polite">
          {t("summary", { got: total - missed, total })}{" "}
          {missed > 0 ? t("toReview", { count: missed }) : t("allDone")}
        </p>
        <div className="tutor-cards__actions">
          {missed > 0 && (
            <button
              ref={primary}
              type="button"
              className="nd-btn"
              onClick={() => onAction({ type: "replayMissed" })}
            >
              {t("replayMissed")}
            </button>
          )}
          <button
            ref={missed > 0 ? undefined : primary}
            type="button"
            className={missed > 0 ? "nd-btn nd-btn-alt" : "nd-btn"}
            onClick={() =>
              onAction({ type: "restart", deckSize: cards.length })
            }
          >
            {t("restart")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tutor-cards">
      <p className="tutor-cards__progress" aria-live="polite">
        {session.round > 1 && <>{t("replayRound")} · </>}
        {t("progress", {
          current: session.position + 1,
          total: session.queue.length,
        })}
      </p>
      <article className="tutor-card" aria-labelledby="tutor-card-question">
        <h2 id="tutor-card-question">{card.question}</h2>
        {session.revealed && (
          <div className="tutor-card__answer" aria-live="polite">
            <h3>{t("answer")}</h3>
            <p>{card.answer}</p>
            <figure>
              <figcaption>{t("source")}</figcaption>
              <blockquote>{card.excerpt}</blockquote>
            </figure>
          </div>
        )}
      </article>
      <div className="tutor-cards__actions">
        {session.revealed ? (
          <>
            <button
              ref={primary}
              type="button"
              className="nd-btn"
              onClick={() => onAction({ type: "mark", result: "got" })}
            >
              {t("gotIt")}
            </button>
            <button
              type="button"
              className="nd-btn nd-btn-alt"
              onClick={() => onAction({ type: "mark", result: "again" })}
            >
              {t("reviewAgain")}
            </button>
          </>
        ) : (
          <button
            ref={primary}
            type="button"
            className="nd-btn"
            onClick={() => onAction({ type: "reveal" })}
          >
            {t("reveal")}
          </button>
        )}
      </div>
    </div>
  );
}
