"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, ListChecks, FileText, Layers } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import AiMarkdown from "@/components/AiMarkdown";
import PageHeader from "@/components/shell/PageHeader";
import Teacher from "@/components/project-tutor/Teacher";
import TutorChat from "@/components/project-tutor/TutorChat";
import TutorFlashcards from "@/components/project-tutor/TutorFlashcards";
import { GITHUB_RATE_LIMITED } from "@/lib/github-rate-limit-client";
import {
  toTutorHistory,
  type TutorChatEntry,
} from "@/lib/project-tutor-history";
import {
  reviewReducer,
  startReview,
  type Flashcard,
  type ReviewAction,
  type ReviewSession,
} from "@/lib/project-tutor-flashcards";
import { ShownError } from "@/lib/shown-error";
import "@/components/project-tutor/tutor.css";

interface Questions {
  easy: string[];
  medium: string[];
  advanced: string[];
}

type QuestionState =
  | { status: "idle" | "loading" }
  | { status: "ready"; questions: Questions }
  | { status: "error"; message: string };

type FlashcardState =
  | { status: "idle" | "loading" | "empty" }
  | { status: "ready"; cards: Flashcard[] }
  | { status: "error"; message: string };

type Tab = "analysis" | "questions" | "chat" | "revision";

const TAB_CONFIG: { id: Tab; icon: typeof FileText }[] = [
  { id: "analysis", icon: FileText },
  { id: "questions", icon: ListChecks },
  { id: "chat", icon: MessageSquare },
  { id: "revision", icon: Layers },
];

const LEVEL_CONFIG: { id: keyof Questions; tone: string }[] = [
  { id: "easy", tone: "#5fe896" },
  { id: "medium", tone: "#ffc94d" },
  { id: "advanced", tone: "#ff8fa2" },
];

async function postTutor(body: Record<string, unknown>, signal?: AbortSignal) {
  const res = await fetch("/api/project-tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ShownError(
      typeof data.error === "string"
        ? data.error
        : "The tutor is unavailable right now."
    );
  }
  return data;
}

export default function ProjectTutorClient() {
  const t = useTranslations("projectTutor");
  const locale = useLocale();

  const [repoUrl, setRepoUrl] = useState("");
  const [analyzedRepo, setAnalyzedRepo] = useState("");
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState("");
  const [questionState, setQuestionState] = useState<QuestionState>({
    status: "idle",
  });
  const questionsRequest = useRef<AbortController | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<TutorChatEntry[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const chatRequest = useRef<AbortController | null>(null);
  // Revision cards and progress live for this repository only: analysing
  // another one clears both.
  const [flashcardState, setFlashcardState] = useState<FlashcardState>({
    status: "idle",
  });
  const [review, setReview] = useState<ReviewSession | null>(null);
  const flashcardsRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("analysis");

  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    const count = TAB_CONFIG.length;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
        next = (index + 1) % count;
        break;
      case "ArrowLeft":
        next = (index + count - 1) % count;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    setActiveTab(TAB_CONFIG[next].id);
    tabRefs.current[next]?.focus();
  }

  useEffect(
    () => () => {
      questionsRequest.current?.abort();
      chatRequest.current?.abort();
      flashcardsRequest.current?.abort();
    },
    []
  );

  const getTranslatedError = (
    message: string,
    fallbackKey:
      "analyzeFailed" | "questionsFailed" | "chatFailed" | "flashcardsFailed"
  ) => {
    switch (message) {
      case "Unauthorized":
        return t("errors.unauthorized");
      case GITHUB_RATE_LIMITED:
        return t("errors.githubRateLimited");
      case "Rate limit exceeded. Try again later.":
        return t("errors.rateLimitExceeded");
      case "repo URL required":
        return t("errors.repoUrlRequired");
      case "Invalid GitHub URL":
        return t("errors.invalidGithubUrl");
      case "Repository not found or not public":
        return t("errors.repoNotPublic");
      case "AI usage limit reached. Please try again later.":
        return t("errors.rateLimitExceeded");
      case "Something went wrong":
        return t("errors.somethingWentWrong");
      case "The tutor is unavailable right now.":
        return t("errors.tutorUnavailable");
      case "The AI service took too long to respond. Please try again.":
        return t("errors.tutorTimedOut");
      default:
        return serverMessage(locale, message, t(`errors.${fallbackKey}`));
    }
  };

  const getTabLabel = (id: Tab) => {
    switch (id) {
      case "analysis":
        return t("tabs.overview");
      case "questions":
        return t("tabs.interviewQuestions");
      case "chat":
        return t("tabs.askTutor");
      case "revision":
        return t("tabs.revision");
    }
  };

  const getLevelLabel = (id: keyof Questions) => {
    switch (id) {
      case "easy":
        return t("questions.levels.easy");
      case "medium":
        return t("questions.levels.medium");
      case "advanced":
        return t("questions.levels.advanced");
    }
  };

  const handleAnalyze = async () => {
    const url = repoUrl.trim();
    if (!url) return;
    setLoading(true);
    setError("");
    setAnalysis("");
    setAnalyzedRepo("");
    setActiveTab("analysis");
    questionsRequest.current?.abort();
    questionsRequest.current = null;
    setQuestionState({ status: "idle" });
    chatRequest.current?.abort();
    chatRequest.current = null;
    setChatLoading(false);
    setChatInput("");
    setChatHistory([]);
    flashcardsRequest.current?.abort();
    flashcardsRequest.current = null;
    setFlashcardState({ status: "idle" });
    setReview(null);

    try {
      const overview = await postTutor({ repoUrl: url, action: "analyze" });
      setAnalysis(overview.analysis ?? "");
      setAnalyzedRepo(url);
    } catch (err) {
      setError(
        err instanceof ShownError
          ? getTranslatedError(err.message, "analyzeFailed")
          : t("errors.analyzeFailed")
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateQuestions = async () => {
    if (!analyzedRepo || questionsRequest.current) return;
    const request = new AbortController();
    questionsRequest.current = request;
    setQuestionState({ status: "loading" });

    try {
      const data = await postTutor(
        { repoUrl: analyzedRepo, action: "questions" },
        request.signal
      );
      if (request.signal.aborted) return;
      const result = data.questions as Questions | null | undefined;
      if (!result || !LEVEL_CONFIG.some(({ id }) => result[id]?.length)) {
        setQuestionState({ status: "error", message: t("questions.empty") });
        return;
      }
      setQuestionState({ status: "ready", questions: result });
    } catch (err) {
      if (request.signal.aborted) return;
      setQuestionState({
        status: "error",
        message:
          err instanceof ShownError
            ? getTranslatedError(err.message, "questionsFailed")
            : t("errors.questionsFailed"),
      });
    } finally {
      if (questionsRequest.current === request) questionsRequest.current = null;
    }
  };

  // The only model call of a revision session: reveal, marking and replay
  // happen here in the browser.
  const handleGenerateFlashcards = async () => {
    if (!analyzedRepo || flashcardsRequest.current) return;
    const request = new AbortController();
    flashcardsRequest.current = request;
    setFlashcardState({ status: "loading" });

    try {
      const data = await postTutor(
        { repoUrl: analyzedRepo, action: "flashcards" },
        request.signal
      );
      if (request.signal.aborted) return;
      const cards = Array.isArray(data.cards)
        ? (data.cards as Flashcard[])
        : null;
      if (!cards) {
        setFlashcardState({
          status: "error",
          message: t("errors.flashcardsFailed"),
        });
        return;
      }
      if (cards.length === 0) {
        setFlashcardState({ status: "empty" });
        return;
      }
      setFlashcardState({ status: "ready", cards });
      setReview(startReview(cards.length));
    } catch (err) {
      if (request.signal.aborted) return;
      setFlashcardState({
        status: "error",
        message:
          err instanceof ShownError
            ? getTranslatedError(err.message, "flashcardsFailed")
            : t("errors.flashcardsFailed"),
      });
    } finally {
      if (flashcardsRequest.current === request)
        flashcardsRequest.current = null;
    }
  };

  const handleReview = (action: ReviewAction) =>
    setReview((session) => session && reviewReducer(session, action));

  const handleChat = async () => {
    const question = chatInput.trim();
    if (!question || chatRequest.current) return;
    // Earlier turns only, taken before the new question is added.
    const history = toTutorHistory(chatHistory);
    const request = new AbortController();
    chatRequest.current = request;
    setChatInput("");
    setChatHistory((prev) => [...prev, { role: "user", text: question }]);
    setChatLoading(true);

    try {
      const data = await postTutor(
        { repoUrl: analyzedRepo, action: "chat", question, history },
        request.signal
      );
      if (request.signal.aborted) return;
      setChatHistory((prev) => [
        ...prev,
        { role: "ai", text: data.answer ?? t("chat.noResponse") },
      ]);
    } catch (err) {
      if (request.signal.aborted) return;
      setChatHistory((prev) => [
        ...prev,
        {
          role: "ai",
          text:
            err instanceof ShownError
              ? getTranslatedError(err.message, "chatFailed")
              : t("errors.chatFailed"),
          isError: true,
        },
      ]);
    } finally {
      if (!request.signal.aborted) {
        chatRequest.current = null;
        setChatLoading(false);
      }
    }
  };

  const hasResults = Boolean(analyzedRepo);
  const questionButtonLabels = {
    idle: t("questions.generate"),
    loading: t("questions.generating"),
    error: t("questions.retry"),
  };
  const flashcardButtonLabels = {
    idle: t("flashcards.generate"),
    loading: t("flashcards.generating"),
    empty: t("flashcards.retry"),
    error: t("flashcards.retry"),
  };

  const lines = [92, 78, 88, 54, 83, 70];

  return (
    <>
      <PageHeader title={t("title")} />
      <div className="tutor">
        <div className="tutor-desk">
          <Teacher frame={loading ? "jump" : error ? "blink" : "idle"}>
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              <p aria-live="polite">
                {loading ? t("analyzingAria") : t("description")}
              </p>
            )}
          </Teacher>
          <form
            className="tutor-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleAnalyze();
            }}
          >
            <label htmlFor="tutor-repo" className="sr-only">
              {t("repoUrlLabel")}
            </label>
            <span className="nd-field">
              <input
                id="tutor-repo"
                type="url"
                inputMode="url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder={t("repoUrlPlaceholder")}
              />
            </span>
            <button
              type="submit"
              disabled={loading || !repoUrl.trim()}
              className="nd-btn"
            >
              {loading ? t("analyzing") : t("analyze")}
            </button>
          </form>
        </div>

        <div className="min-w-0">
          {hasResults && !loading && (
            <div
              role="tablist"
              aria-label={t("tabs.ariaLabel")}
              className="tutor-tabs"
            >
              {TAB_CONFIG.map(({ id, icon: Icon }, index) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  ref={(button) => {
                    tabRefs.current[index] = button;
                  }}
                  aria-selected={activeTab === id}
                  tabIndex={activeTab === id ? 0 : -1}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  onClick={() => setActiveTab(id)}
                >
                  <Icon aria-hidden="true" />
                  {getTabLabel(id)}
                </button>
              ))}
            </div>
          )}

          <div className="tutor-board night" aria-busy={loading}>
            {loading && (
              <div className="tutor-writing" aria-hidden="true">
                {lines.map((width, i) => (
                  <i
                    key={i}
                    style={{
                      width: `${width}%`,
                      animationDelay: `${i * 0.3}s`,
                    }}
                  />
                ))}
              </div>
            )}

            {!loading && !hasResults && (
              <div className="tutor-empty">
                <ProjectSketch />
                {!error && <p>{t("emptyState")}</p>}
              </div>
            )}

            {hasResults && !loading && (
              <>
                <p className="tutor-repo">
                  {analyzedRepo
                    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "")
                    .replace(/\/$/, "")}
                </p>

                {activeTab === "analysis" &&
                  (analysis ? (
                    <AiMarkdown text={analysis} className="tutor-md" />
                  ) : (
                    <p>{t("analysis.empty")}</p>
                  ))}

                {activeTab === "questions" &&
                  (questionState.status === "ready" ? (
                    LEVEL_CONFIG.map(({ id, tone }) => (
                      <section
                        key={id}
                        className="tutor-level"
                        style={{ ["--tone" as string]: tone }}
                      >
                        <h2>{getLevelLabel(id)}</h2>
                        <ol>
                          {(questionState.questions[id] ?? []).map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ol>
                      </section>
                    ))
                  ) : (
                    <>
                      {questionState.status === "error" ? (
                        <p role="alert" className="!text-[#ff9fb0]">
                          {questionState.message}
                        </p>
                      ) : (
                        <p>{t("questions.onDemand")}</p>
                      )}
                      <button
                        type="button"
                        className="nd-btn mt-6"
                        disabled={questionState.status === "loading"}
                        onClick={() => void handleGenerateQuestions()}
                      >
                        <span aria-live="polite">
                          {questionButtonLabels[questionState.status]}
                        </span>
                      </button>
                    </>
                  ))}

                {activeTab === "chat" && (
                  <TutorChat
                    history={chatHistory}
                    waiting={chatLoading}
                    question={chatInput}
                    onQuestionChange={setChatInput}
                    onAsk={() => void handleChat()}
                  />
                )}

                {activeTab === "revision" &&
                  (flashcardState.status === "ready" && review ? (
                    <TutorFlashcards
                      cards={flashcardState.cards}
                      session={review}
                      onAction={handleReview}
                    />
                  ) : (
                    <>
                      {flashcardState.status === "error" ? (
                        <p role="alert" className="!text-[#ff9fb0]">
                          {flashcardState.message}
                        </p>
                      ) : flashcardState.status === "empty" ? (
                        <p role="status">{t("flashcards.empty")}</p>
                      ) : (
                        <p>{t("flashcards.onDemand")}</p>
                      )}
                      <button
                        type="button"
                        className="nd-btn mt-6"
                        disabled={flashcardState.status === "loading"}
                        onClick={() => void handleGenerateFlashcards()}
                      >
                        <span aria-live="polite">
                          {
                            flashcardButtonLabels[
                              flashcardState.status === "ready"
                                ? "idle"
                                : flashcardState.status
                            ]
                          }
                        </span>
                      </button>
                    </>
                  ))}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** A folder with files under it, as drawn on the empty board. */
function ProjectSketch() {
  return (
    <svg viewBox="0 0 340 170" aria-hidden="true">
      <path d="M130 14h28l8 10h44v36h-80zM170 60v26M50 112V86h240v26M170 86v26" />
      <path d="M24 112h52v44H24zM144 112h52v44h-52zM264 112h52v44h-52z" />
      <path d="M34 126h32M34 136h22M34 146h28M154 126h22M154 136h32M154 146h18M274 126h28M274 136h32M274 146h20" />
    </svg>
  );
}
