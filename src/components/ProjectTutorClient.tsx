"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, ListChecks, FileText, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Same limits enforced by src/lib/project-tutor.
const MAX_QUESTION_CHARS = 1000;
const MAX_CHAT_HISTORY_TURNS = 6;
const MAX_HISTORY_TEXT_CHARS = 600;

interface Questions {
  easy: string[];
  medium: string[];
  advanced: string[];
}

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

async function postTutor(body: Record<string, unknown>, signal?: AbortSignal) {
  const res = await fetch("/api/project-tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.error === "string"
        ? data.error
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
  const [questions, setQuestions] = useState<Questions | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<
    { role: "user" | "ai"; text: string; isError?: boolean }[]
  >([]);
  const [chatLoading, setChatLoading] = useState(false);
  const chatRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("analysis");

  useEffect(() => () => chatRequest.current?.abort(), []);

  const getTranslatedError = (
    serverMessage: string,
    fallbackKey: "analyzeFailed" | "chatFailed"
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
    setQuestions(null);
    chatRequest.current?.abort();
    chatRequest.current = null;
    setChatLoading(false);
    setChatInput("");
    setChatHistory([]);

    const [overview, interviewQuestions] = await Promise.allSettled([
      postTutor({ repoUrl: url, action: "analyze" }),
      postTutor({ repoUrl: url, action: "questions" }),
    ]);
    const nextQuestions =
      interviewQuestions.status === "fulfilled"
        ? (interviewQuestions.value?.questions ?? null)
        : null;

    setAnalysis(
      overview.status === "fulfilled" ? (overview.value?.analysis ?? "") : ""
    );
    setQuestions(nextQuestions);
    setAnalyzedRepo(url);
    setActiveTab(
      overview.status === "rejected" && nextQuestions ? "questions" : "analysis"
    );

    const failure = [overview, interviewQuestions].find(
      (result) => result.status === "rejected"
    );
    if (failure) {
      setError(
        failure.reason instanceof Error
          ? getTranslatedError(failure.reason.message, "analyzeFailed")
          : t("errors.analyzeFailed")
      );
    }
    setLoading(false);
  };

  const handleChat = async () => {
    const question = chatInput.trim();
    if (!question || chatRequest.current) return;
    const recentHistory = chatHistory
      .filter((entry) => !entry.isError && entry.text.trim().length > 0)
      .slice(-MAX_CHAT_HISTORY_TURNS)
      .map((entry) => ({
        role: entry.role === "ai" ? ("assistant" as const) : ("user" as const),
        content: entry.text.slice(0, MAX_HISTORY_TEXT_CHARS),
      }));
    const request = new AbortController();
    chatRequest.current = request;
    setChatInput("");
    setChatHistory((prev) => [...prev, { role: "user", text: question }]);
    setChatLoading(true);

    try {
      const data = await postTutor(
        recentHistory.length > 0
          ? {
              repoUrl: analyzedRepo,
              action: "chat",
              question,
              history: recentHistory,
            }
          : { repoUrl: analyzedRepo, action: "chat", question },
        request.signal
      );
      if (request.signal.aborted) return;
      setChatHistory((prev) => [
        ...prev,
        {
          role: "ai",
          text: data.answer ?? t("chat.noResponse"),
          ...(data.answer ? {} : { isError: true }),
        },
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

  const hasResults = Boolean(analysis || questions);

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
                <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--card-foreground)]">
                  {analysis}
                </div>
              ) : (
                <p className="text-sm text-[var(--muted-foreground)]">
                  {t("analysis.empty")}
                </p>
              )}
            </div>
          )}

          {activeTab === "questions" && (
            <div className="grid gap-4">
              {questions ? (
                LEVEL_CONFIG.map(({ id, dot }) => (
                  <section key={id} className="px-frame bg-[var(--card)] p-5">
                    <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                      <span
                        className={cn("h-2 w-2 rounded-full", dot)}
                        aria-hidden="true"
                      />
                      {getLevelLabel(id)}
                    </h2>
                    <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[var(--card-foreground)]">
                      {(questions[id] ?? []).map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ol>
                  </section>
                ))
              ) : (
                <p className="text-sm text-[var(--muted-foreground)]">
                  {t("questions.empty")}
                </p>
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
                        "max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm leading-relaxed",
                        msg.role === "user"
                          ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : "bg-[var(--control)] text-[var(--foreground)]"
                      )}
                    >
                      {msg.text}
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
