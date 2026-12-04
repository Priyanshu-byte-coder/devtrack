/**
 * Normalisation for Project Tutor interview questions returned by Groq.
 */

import { parseLlmJson } from "@/lib/llm-json";

export type QuestionLevel = "easy" | "medium" | "advanced";
export type TutorQuestions = Record<QuestionLevel, string[]>;

const QUESTION_LEVELS: QuestionLevel[] = ["easy", "medium", "advanced"];
const MAX_QUESTIONS_PER_LEVEL = 5;
const MAX_QUESTION_LENGTH = 500;

export const FALLBACK_QUESTIONS: TutorQuestions = {
  easy: [
    "What is the main purpose of this project?",
    "What technologies did you use?",
    "How do you run this project locally?",
  ],
  medium: [
    "How did you structure your codebase?",
    "What was the most challenging part?",
    "How did you handle errors?",
  ],
  advanced: [
    "How would you scale this?",
    "What would you do differently?",
    "How would you add authentication?",
  ],
};

/**
 * Turns the model's reply into exactly the shape the client renders
 * (`Record<level, string[]>`). The client maps each entry straight into JSX,
 * so a non-string item (e.g. `{ "question": "..." }`) would crash the page.
 * Accepts `{ question }`/`{ text }` objects and a `{ questions: {...} }`
 * wrapper; any level that yields nothing falls back to the default set.
 */
export function normalizeTutorQuestions(raw: string): TutorQuestions {
  const parsed = parseLlmJson<Record<string, unknown>>(raw, {
    expect: "object",
  });
  const source =
    parsed &&
    parsed.questions &&
    typeof parsed.questions === "object" &&
    !Array.isArray(parsed.questions)
      ? (parsed.questions as Record<string, unknown>)
      : parsed;

  const toText = (item: unknown): string | null => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") {
      const { question, text } = item as Record<string, unknown>;
      if (typeof question === "string") return question;
      if (typeof text === "string") return text;
    }
    return null;
  };

  const result = {} as TutorQuestions;
  for (const level of QUESTION_LEVELS) {
    const items = source?.[level];
    const cleaned = Array.isArray(items)
      ? items
          .map(toText)
          .filter((q): q is string => q !== null)
          .map((q) => q.trim().slice(0, MAX_QUESTION_LENGTH))
          .filter((q) => q.length > 0)
          .slice(0, MAX_QUESTIONS_PER_LEVEL)
      : [];
    result[level] = cleaned.length > 0 ? cleaned : FALLBACK_QUESTIONS[level];
  }
  return result;
}
