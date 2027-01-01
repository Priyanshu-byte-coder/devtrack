import { useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import AiMarkdown from "@/components/AiMarkdown";
import type { TutorChatEntry } from "@/lib/project-tutor-history";

// Same limit the API enforces (MAX_QUESTION_CHARS in lib/project-tutor).
const MAX_QUESTION_CHARS = 1000;

/** The conversation with the tutor, and the field to ask the next question. */
export default function TutorChat({
  history,
  waiting,
  question,
  onQuestionChange,
  onAsk,
}: {
  history: TutorChatEntry[];
  waiting: boolean;
  question: string;
  onQuestionChange: (question: string) => void;
  onAsk: () => void;
}) {
  const t = useTranslations("projectTutor.chat");
  const list = useRef<HTMLDivElement>(null);

  // The newest message is the one to read.
  useEffect(() => {
    const box = list.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [history.length, waiting]);

  return (
    <>
      <div ref={list} className="tutor-chat" aria-live="polite">
        {history.length === 0 && <p className="m-auto">{t("empty")}</p>}
        {history.map((entry, i) => (
          <div
            key={i}
            data-from={entry.role}
            data-error={entry.isError || undefined}
          >
            {entry.role === "user" ? (
              entry.text
            ) : (
              <AiMarkdown text={entry.text} />
            )}
          </div>
        ))}
        {waiting && <div data-from="ai">{t("thinking")}</div>}
      </div>
      <form
        className="tutor-form"
        onSubmit={(e) => {
          e.preventDefault();
          onAsk();
        }}
      >
        <label htmlFor="tutor-question" className="sr-only">
          {t("questionLabel")}
        </label>
        <span className="nd-field">
          <input
            id="tutor-question"
            type="text"
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            placeholder={t("questionPlaceholder")}
            maxLength={MAX_QUESTION_CHARS}
            autoComplete="off"
          />
        </span>
        <button
          type="submit"
          aria-label={t("sendAria")}
          disabled={waiting || !question.trim()}
          className="nd-btn"
        >
          <Send aria-hidden="true" className="h-5 w-5" />
        </button>
      </form>
    </>
  );
}
