"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, ListChecks, FileText, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import AiMarkdown from "@/components/AiMarkdown";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  toTutorHistory,
  type TutorChatEntry,
} from "@/lib/project-tutor-history";

// Same limits the API enforces (MAX_QUESTION_CHARS and MAX_ANSWER_CHARS in lib/project-tutor).
const MAX_QUESTION_CHARS = 1000;
const MAX_ANSWER_CHARS = 2000;

interface Questions {
  easy: string[];
  medium: string[];
  advanced: string[];
}

interface PracticeEvidence {
  path: string;
  lineStart?: number;
  lineEnd?: number;
  reason?: string;
  url?: string;
}

interface PracticeFeedback {
  strengths: string[];
  improvements: string[];
  evidence: PracticeEvidence[];
  unverifiableClaims: string[];
}

interface PracticeEntry {
  open: boolean;
  draft: string;
  loading: boolean;
  error: string;
  feedback: PracticeFeedback | null;
}

const EMPTY_PRACTICE_ENTRY: PracticeEntry = {
  open: false,
  draft: "",
  loading: false,
  error: "",
  feedback: null,
};

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function isVerifiedGitHubUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === "github.com"
    );
  } catch {
    return false;
  }
}

function isPracticeEvidence(value: unknown): value is PracticeEvidence {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const item = value as Record<string, unknown>;
  if (typeof item.path !== "string" || !item.path.trim()) return false;
  if (item.lineStart !== undefined && !isPositiveInt(item.lineStart)) {
    return false;
  }
  if (item.lineEnd !== undefined) {
    if (!isPositiveInt(item.lineEnd)) return false;
    if (typeof item.lineStart !== "number" || item.lineEnd < item.lineStart) {
      return false;
    }
  }
  if (item.reason !== undefined && typeof item.reason !== "string") {
    return false;
  }
  if (item.url !== undefined && !isVerifiedGitHubUrl(item.url)) {
    return false;
  }
  return true;
}

function isPracticeFeedback(value: unknown): value is PracticeFeedback {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    isStringArray(v.strengths) &&
    isStringArray(v.improvements) &&
    Array.isArray(v.evidence) &&
    v.evidence.every(isPracticeEvidence) &&
    isStringArray(v.unverifiableClaims)
  );
}

function formatEvidenceLabel(item: PracticeEvidence): string {
  if (typeof item.lineStart !== "number") return item.path;
  if (typeof item.lineEnd === "number" && item.lineEnd > item.lineStart) {
    return `${item.path}#L${item.lineStart}-L${item.lineEnd}`;
  }
  return `${item.path}#L${item.lineStart}`;
}

type QuestionState =
  | { status: "idle" | "loading" }
  | { status: "ready"; questions: Questions }
  | { status: "error"; message: string };

type Tab = "analysis" | "questions" | "chat";

const TAB_CONFIG: { id: Tab; icon: typeof FileText }[] = [
  { id: "analysis", icon: FileText },
  { id: "questions", icon: ListChecks },
  { id: "chat", icon: MessageSquare },
];

const LEVEL_CONFIG: { id: keyof Questions; dot: string }[] = [
  { id: "easy", dot: "bg-success" },
  { id: "medium", dot: "bg-warning" },
  { id: "advanced", dot: "bg-destructive" },
];

class TutorApiError extends Error {}

async function postTutor(body: Record<string, unknown>, signal?: AbortSignal) {
  const res = await fetch("/api/project-tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new TutorApiError(
      typeof data.error === "string"
        ? data.error
        : res.status === 401
          ? "Unauthorized"
          : "The tutor is unavailable right now."
    );
  }
  return data;
}

const inputClass =
  "h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]";

export default function ProjectTutorClient() {
  const t = useTranslations("projectTutor");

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
  const [practiceState, setPracticeState] = useState<
    Record<string, PracticeEntry>
  >({});
  const practiceRequests = useRef<Map<string, AbortController>>(new Map());
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("analysis");

  const abortAllPracticeRequests = () => {
    practiceRequests.current.forEach((controller) => controller.abort());
    practiceRequests.current.clear();
  };

  useEffect(
    () => () => {
      questionsRequest.current?.abort();
      chatRequest.current?.abort();
      abortAllPracticeRequests();
    },
    []
  );

  const getTranslatedError = (
    serverMessage: string,
    fallbackKey:
      "analyzeFailed" | "questionsFailed" | "chatFailed" | "practiceFailed"
  ) => {
    switch (serverMessage) {
      case "Unauthorized":
        return t("errors.unauthorized");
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
      case "Interview question required":
        return t("errors.interviewQuestionRequired");
      case "Answer required":
        return t("practice.answerRequired");
      case `Interview question must be at most ${MAX_QUESTION_CHARS} characters`:
        return t("errors.interviewQuestionTooLong", {
          max: MAX_QUESTION_CHARS,
        });
      case `Answer must be at most ${MAX_ANSWER_CHARS} characters`:
        return t("errors.answerTooLong", { max: MAX_ANSWER_CHARS });
      case "Something went wrong":
        return t("errors.somethingWentWrong");
      case "The tutor is unavailable right now.":
        return t("errors.tutorUnavailable");
      default:
        return serverMessage || t(`errors.${fallbackKey}`);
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
    abortAllPracticeRequests();
    setPracticeState({});

    try {
      const overview = await postTutor({ repoUrl: url, action: "analyze" });
      setAnalysis(overview.analysis ?? "");
      setAnalyzedRepo(url);
    } catch (err) {
      setError(
        err instanceof Error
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
    abortAllPracticeRequests();
    setPracticeState({});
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
          err instanceof Error
            ? getTranslatedError(err.message, "questionsFailed")
            : t("errors.questionsFailed"),
      });
    } finally {
      if (questionsRequest.current === request) questionsRequest.current = null;
    }
  };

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
            err instanceof Error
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

  const updatePracticeEntry = (
    key: string,
    updater: (prev: PracticeEntry) => PracticeEntry
  ) => {
    setPracticeState((prev) => ({
      ...prev,
      [key]: updater(prev[key] ?? EMPTY_PRACTICE_ENTRY),
    }));
  };

  const togglePractice = (key: string) => {
    updatePracticeEntry(key, (entry) => ({ ...entry, open: !entry.open }));
  };

  const updatePracticeDraft = (key: string, value: string) => {
    const nextDraft = value.slice(0, MAX_ANSWER_CHARS);
    updatePracticeEntry(key, (entry) => {
      if (entry.loading || entry.draft === nextDraft) return entry;
      return {
        ...entry,
        draft: nextDraft,
        error: "",
        feedback: null,
      };
    });
  };

  const handlePracticeSubmit = async (
    key: string,
    interviewQuestion: string
  ) => {
    if (!analyzedRepo || practiceRequests.current.has(key)) return;
    const current = practiceState[key] ?? EMPTY_PRACTICE_ENTRY;
    const answer = current.draft.trim();
    if (!answer) {
      updatePracticeEntry(key, (entry) => ({
        ...entry,
        error: t("practice.answerRequired"),
      }));
      return;
    }

    const request = new AbortController();
    practiceRequests.current.set(key, request);
    updatePracticeEntry(key, (entry) => ({
      ...entry,
      loading: true,
      error: "",
    }));

    try {
      const data = await postTutor(
        {
          repoUrl: analyzedRepo,
          action: "practice",
          interviewQuestion,
          answer,
        },
        request.signal
      );
      if (
        request.signal.aborted ||
        practiceRequests.current.get(key) !== request
      ) {
        return;
      }
      if (!isPracticeFeedback(data.feedback)) {
        updatePracticeEntry(key, (entry) => ({
          ...entry,
          error: t("errors.practiceFailed"),
        }));
        return;
      }
      const feedback = data.feedback;
      updatePracticeEntry(key, (entry) => ({
        ...entry,
        error: "",
        feedback,
      }));
    } catch (err) {
      if (
        request.signal.aborted ||
        practiceRequests.current.get(key) !== request
      ) {
        return;
      }
      updatePracticeEntry(key, (entry) => ({
        ...entry,
        error:
          err instanceof TutorApiError
            ? getTranslatedError(err.message, "practiceFailed")
            : t("errors.practiceFailed"),
      }));
    } finally {
      if (practiceRequests.current.get(key) === request) {
        practiceRequests.current.delete(key);
        if (!request.signal.aborted) {
          updatePracticeEntry(key, (entry) => ({ ...entry, loading: false }));
        }
      }
    }
  };

  const hasResults = Boolean(analyzedRepo);
  const questionButtonLabels = {
    idle: t("questions.generate"),
    loading: t("questions.generating"),
    error: t("questions.retry"),
  };

  return (
    <div className="max-w-4xl">
      <PageHeader title={t("title")} description={t("description")} />

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void handleAnalyze();
        }}
      >
        <label htmlFor="tutor-repo" className="sr-only">
          {t("repoUrlLabel")}
        </label>
        <input
          id="tutor-repo"
          type="url"
          inputMode="url"
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          placeholder={t("repoUrlPlaceholder")}
          className={inputClass}
        />
        <Button type="submit" disabled={loading || !repoUrl.trim()}>
          {loading ? t("analyzing") : t("analyze")}
        </Button>
      </form>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] px-3 py-2 text-sm text-[var(--destructive)]"
        >
          {error}
        </p>
      )}

      {loading && (
        <div className="mt-6 space-y-3" aria-busy="true" aria-live="polite">
          <span className="sr-only">{t("analyzingAria")}</span>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-xl bg-[var(--card-muted)]"
            />
          ))}
        </div>
      )}

      {!loading && !hasResults && !error && (
        <div className="mt-6 rounded-xl border border-dashed border-[var(--border)] px-6 py-10 text-center text-sm text-[var(--muted-foreground)]">
          {t("emptyState")}
        </div>
      )}

      {hasResults && !loading && (
        <div className="mt-6">
          <div
            role="tablist"
            aria-label={t("tabs.ariaLabel")}
            className="mb-4 inline-flex rounded-lg border border-[var(--border)] bg-[var(--card)] p-0.5"
          >
            {TAB_CONFIG.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  activeTab === id
                    ? "bg-[var(--control)] text-[var(--foreground)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {getTabLabel(id)}
              </button>
            ))}
          </div>

          {activeTab === "analysis" && (
            <div className="px-frame bg-[var(--card)] p-5">
              {analysis ? (
                <AiMarkdown
                  text={analysis}
                  className="text-sm leading-relaxed text-[var(--card-foreground)]"
                />
              ) : (
                <p className="text-sm text-[var(--muted-foreground)]">
                  {t("analysis.empty")}
                </p>
              )}
            </div>
          )}

          {activeTab === "questions" && (
            <div className="grid gap-4">
              {questionState.status === "ready" ? (
                LEVEL_CONFIG.map(({ id, dot }) => (
                  <section key={id} className="px-frame bg-[var(--card)] p-5">
                    <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                      <span
                        className={cn("h-2 w-2 rounded-full", dot)}
                        aria-hidden="true"
                      />
                      {getLevelLabel(id)}
                    </h2>
                    <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[var(--card-foreground)]">
                      {(questionState.questions[id] ?? []).map((q, i) => {
                        const key = `${id}:${i}`;
                        const entry =
                          practiceState[key] ?? EMPTY_PRACTICE_ENTRY;
                        const textareaId = `practice-answer-${id}-${i}`;

                        return (
                          <li key={i}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <span className="min-w-0 flex-1">{q}</span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-expanded={entry.open}
                                onClick={() => togglePractice(key)}
                              >
                                {entry.open
                                  ? t("practice.close")
                                  : t("practice.open")}
                              </Button>
                            </div>

                            {entry.open && (
                              <div
                                className="mt-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3"
                                aria-busy={entry.loading}
                              >
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void handlePracticeSubmit(key, q);
                                  }}
                                >
                                  <label
                                    htmlFor={textareaId}
                                    className="mb-1.5 block text-xs font-medium text-[var(--foreground)]"
                                  >
                                    {t("practice.answerLabel")}
                                  </label>
                                  <textarea
                                    id={textareaId}
                                    rows={3}
                                    maxLength={MAX_ANSWER_CHARS}
                                    disabled={entry.loading}
                                    value={entry.draft}
                                    onChange={(e) =>
                                      updatePracticeDraft(key, e.target.value)
                                    }
                                    placeholder={t(
                                      "practice.answerPlaceholder"
                                    )}
                                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                                  />
                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs text-[var(--muted-foreground)]">
                                      {t("practice.charCount", {
                                        count: entry.draft.length,
                                        max: MAX_ANSWER_CHARS,
                                      })}
                                    </span>
                                    <Button
                                      type="submit"
                                      size="sm"
                                      disabled={
                                        entry.loading || !entry.draft.trim()
                                      }
                                    >
                                      {entry.loading
                                        ? t("practice.checking")
                                        : t("practice.checkAnswer")}
                                    </Button>
                                  </div>
                                </form>

                                {entry.error && (
                                  <p
                                    role="alert"
                                    className="mt-3 rounded-lg border border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] px-3 py-2 text-xs text-[var(--destructive)]"
                                  >
                                    {entry.error}
                                  </p>
                                )}

                                {entry.feedback && (
                                  <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3 text-xs">
                                    <div>
                                      <h3 className="font-semibold text-[var(--foreground)]">
                                        {t("practice.sections.strengths")}
                                      </h3>
                                      {entry.feedback.strengths.length > 0 ? (
                                        <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--card-foreground)]">
                                          {entry.feedback.strengths.map(
                                            (item, idx) => (
                                              <li key={idx}>{item}</li>
                                            )
                                          )}
                                        </ul>
                                      ) : (
                                        <p className="mt-1 text-[var(--muted-foreground)]">
                                          {t("practice.none")}
                                        </p>
                                      )}
                                    </div>

                                    <div>
                                      <h3 className="font-semibold text-[var(--foreground)]">
                                        {t("practice.sections.improvements")}
                                      </h3>
                                      {entry.feedback.improvements.length >
                                      0 ? (
                                        <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--card-foreground)]">
                                          {entry.feedback.improvements.map(
                                            (item, idx) => (
                                              <li key={idx}>{item}</li>
                                            )
                                          )}
                                        </ul>
                                      ) : (
                                        <p className="mt-1 text-[var(--muted-foreground)]">
                                          {t("practice.none")}
                                        </p>
                                      )}
                                    </div>

                                    <div>
                                      <h3 className="font-semibold text-[var(--foreground)]">
                                        {t("practice.sections.evidence")}
                                      </h3>
                                      {entry.feedback.evidence.length > 0 ? (
                                        <ul className="mt-1 space-y-1.5 text-[var(--card-foreground)]">
                                          {entry.feedback.evidence.map(
                                            (item, idx) => {
                                              const label =
                                                formatEvidenceLabel(item);
                                              return (
                                                <li key={idx}>
                                                  {isVerifiedGitHubUrl(
                                                    item.url
                                                  ) ? (
                                                    <a
                                                      href={item.url}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="font-mono text-[var(--accent)] underline underline-offset-2"
                                                    >
                                                      {label}
                                                    </a>
                                                  ) : (
                                                    <code className="font-mono">
                                                      {label}
                                                    </code>
                                                  )}
                                                  {item.reason && (
                                                    <span className="text-[var(--muted-foreground)]">
                                                      {" "}
                                                      — {item.reason}
                                                    </span>
                                                  )}
                                                </li>
                                              );
                                            }
                                          )}
                                        </ul>
                                      ) : (
                                        <p className="mt-1 text-[var(--muted-foreground)]">
                                          {t("practice.noEvidence")}
                                        </p>
                                      )}
                                    </div>

                                    <div>
                                      <h3 className="font-semibold text-[var(--foreground)]">
                                        {t(
                                          "practice.sections.unverifiableClaims"
                                        )}
                                      </h3>
                                      {entry.feedback.unverifiableClaims
                                        .length > 0 ? (
                                        <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--card-foreground)]">
                                          {entry.feedback.unverifiableClaims.map(
                                            (item, idx) => (
                                              <li key={idx}>{item}</li>
                                            )
                                          )}
                                        </ul>
                                      ) : (
                                        <p className="mt-1 text-[var(--muted-foreground)]">
                                          {t("practice.none")}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                ))
              ) : (
                <div className="px-frame bg-[var(--card)] p-5">
                  {questionState.status === "error" ? (
                    <p
                      role="alert"
                      className="mb-3 text-sm text-[var(--destructive)]"
                    >
                      {questionState.message}
                    </p>
                  ) : (
                    <p className="mb-3 text-sm text-[var(--muted-foreground)]">
                      {t("questions.onDemand")}
                    </p>
                  )}
                  <Button
                    type="button"
                    disabled={questionState.status === "loading"}
                    onClick={() => void handleGenerateQuestions()}
                  >
                    <span aria-live="polite">
                      {questionButtonLabels[questionState.status]}
                    </span>
                  </Button>
                </div>
              )}
            </div>
          )}

          {activeTab === "chat" && (
            <div className="overflow-hidden px-frame bg-[var(--card)]">
              <div
                className="flex h-[360px] flex-col gap-3 overflow-y-auto p-4"
                aria-live="polite"
              >
                {chatHistory.length === 0 && (
                  <p className="m-auto max-w-sm text-center text-sm text-[var(--muted-foreground)]">
                    {t("chat.empty")}
                  </p>
                )}
                {chatHistory.map((msg, i) => (
                  <div
                    key={i}
                    className={cn(
                      "flex",
                      msg.role === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    <div
                      className={cn(
                        "max-w-[80%] rounded-lg px-3 py-2 text-sm leading-relaxed",
                        msg.role === "user"
                          ? "whitespace-pre-wrap bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : "bg-[var(--control)] text-[var(--foreground)]"
                      )}
                    >
                      {msg.role === "user" ? (
                        msg.text
                      ) : (
                        <AiMarkdown text={msg.text} />
                      )}
                    </div>
                  </div>
                ))}
                {chatLoading && (
                  <div className="w-fit rounded-lg bg-[var(--control)] px-3 py-2 text-sm text-[var(--muted-foreground)]">
                    {t("chat.thinking")}
                  </div>
                )}
              </div>
              <form
                className="flex gap-2 border-t border-[var(--border)] p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleChat();
                }}
              >
                <label htmlFor="tutor-question" className="sr-only">
                  {t("chat.questionLabel")}
                </label>
                <input
                  id="tutor-question"
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={t("chat.questionPlaceholder")}
                  maxLength={MAX_QUESTION_CHARS}
                  className={inputClass}
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label={t("chat.sendAria")}
                  disabled={chatLoading || !chatInput.trim()}
                >
                  <Send aria-hidden="true" />
                </Button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
