"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

// Same answer length limit the API enforces (MAX_ANSWER_CHARS in lib/project-tutor).
export const MAX_ANSWER_CHARS = 2000;

export interface PracticeEvidence {
  path: string;
  lineStart?: number;
  lineEnd?: number;
  reason?: string;
  url?: string;
}

export interface PracticeFeedback {
  strengths: string[];
  improvements: string[];
  evidence: PracticeEvidence[];
  unverifiableClaims: string[];
}

export interface PracticeEntry {
  open: boolean;
  draft: string;
  loading: boolean;
  error: string;
  feedback: PracticeFeedback | null;
}

export const EMPTY_PRACTICE_ENTRY: PracticeEntry = {
  open: false,
  draft: "",
  loading: false,
  error: "",
  feedback: null,
};

export function isVerifiedGitHubUrl(url: unknown): url is string {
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

function formatEvidenceLabel(item: PracticeEvidence): string {
  if (typeof item.lineStart !== "number") return item.path;
  if (typeof item.lineEnd === "number" && item.lineEnd > item.lineStart) {
    return `${item.path}#L${item.lineStart}-L${item.lineEnd}`;
  }
  return `${item.path}#L${item.lineStart}`;
}

const SECTION_HEADING_CLASS =
  "font-pixel text-[11px] uppercase tracking-[0.12em] text-[var(--foreground)]";

function FeedbackTextList({
  heading,
  items,
  emptyLabel,
}: {
  heading: string;
  items: string[];
  emptyLabel: string;
}) {
  return (
    <div>
      <h3 className={SECTION_HEADING_CLASS}>{heading}</h3>
      {items.length > 0 ? (
        <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--card-foreground)]">
          {items.map((item, idx) => (
            <li key={idx} className="break-words">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[var(--muted-foreground)]">{emptyLabel}</p>
      )}
    </div>
  );
}

export interface PracticePanelProps {
  level: string;
  index: number;
  question: string;
  entry: PracticeEntry;
  onToggle: () => void;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
}

/**
 * Per-question interview answer practice UI rendered inside a Project Tutor
 * question card (`px-frame`). All state, caching, and request cancellation stay
 * in the parent `ProjectTutorClient`.
 */
export default function PracticePanel({
  level,
  index,
  question,
  entry,
  onToggle,
  onDraftChange,
  onSubmit,
}: PracticePanelProps) {
  const t = useTranslations("projectTutor");
  const textareaId = `practice-answer-${level}-${index}`;
  const panelId = `practice-panel-${level}-${index}`;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-[min(100%,14rem)] flex-1 break-words">
          {question}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-auto min-h-8 max-w-full shrink-0 whitespace-normal py-1.5 text-center"
          aria-expanded={entry.open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          {entry.open ? t("practice.close") : t("practice.open")}
        </Button>
      </div>

      {entry.open && (
        <div
          id={panelId}
          className="mt-2.5 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3"
          aria-busy={entry.loading}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <label
              htmlFor={textareaId}
              className={`mb-1.5 block ${SECTION_HEADING_CLASS}`}
            >
              {t("practice.answerLabel")}
            </label>
            <textarea
              id={textareaId}
              rows={3}
              maxLength={MAX_ANSWER_CHARS}
              disabled={entry.loading}
              value={entry.draft}
              onChange={(e) => onDraftChange(e.target.value)}
              placeholder={t("practice.answerPlaceholder")}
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
                className="h-auto min-h-8 max-w-full shrink-0 whitespace-normal py-1.5"
                disabled={entry.loading || !entry.draft.trim()}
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
              className="mt-3 break-words rounded-lg border border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] px-3 py-2 text-xs text-[var(--destructive)]"
            >
              {entry.error}
            </p>
          )}

          {entry.feedback && (
            <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3 text-xs">
              <FeedbackTextList
                heading={t("practice.sections.strengths")}
                items={entry.feedback.strengths}
                emptyLabel={t("practice.none")}
              />
              <FeedbackTextList
                heading={t("practice.sections.improvements")}
                items={entry.feedback.improvements}
                emptyLabel={t("practice.none")}
              />

              <div>
                <h3 className={SECTION_HEADING_CLASS}>
                  {t("practice.sections.evidence")}
                </h3>
                {entry.feedback.evidence.length > 0 ? (
                  <ul className="mt-1 space-y-1.5 text-[var(--card-foreground)]">
                    {entry.feedback.evidence.map((item, idx) => {
                      const label = formatEvidenceLabel(item);
                      return (
                        <li key={idx} className="break-words">
                          {isVerifiedGitHubUrl(item.url) ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="break-all font-mono text-[var(--accent)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                            >
                              {label}
                            </a>
                          ) : (
                            <code className="break-all font-mono">{label}</code>
                          )}
                          {item.reason && (
                            <span className="text-[var(--muted-foreground)]">
                              {" "}
                              — {item.reason}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-[var(--muted-foreground)]">
                    {t("practice.noEvidence")}
                  </p>
                )}
              </div>

              <FeedbackTextList
                heading={t("practice.sections.unverifiableClaims")}
                items={entry.feedback.unverifiableClaims}
                emptyLabel={t("practice.none")}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
