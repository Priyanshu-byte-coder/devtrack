import { defaultLocale } from "@/i18n/config";
import type { WeeklyProductivityPromptParams } from "@/lib/ai-prompts";

export interface AiInsightsValidationResult {
  valid: boolean;
  reasons: string[];
}

const NUMBER_WORDS = [
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

const WINDOW_CONSTANT_RE =
  /(?<![\w.])(?:30|90)(?:d\b|[\s-]+(?:days?|d[ií]as?|दिन(?:ों)?)(?!\s+streak\b))/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractNumericTokens(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((token) =>
    Number(token.replace(/,/g, ""))
  );
}

function supportedTrendNumbers(trendLabel: string): Set<number> {
  return new Set(extractNumericTokens(trendLabel));
}

function supportedNumbers(params: WeeklyProductivityPromptParams): Set<number> {
  const supported = new Set<number>([
    params.activeDays,
    params.currentStreak,
    params.totalCommits,
    params.prsMerged,
    params.prsOpen,
    ...supportedTrendNumbers(params.trendLabel),
  ]);
  if (params.medianMergeTimeDays !== null) {
    supported.add(params.medianMergeTimeDays);
    supported.add(Number(params.medianMergeTimeDays.toFixed(1)));
  }
  return supported;
}

function extractQuotedRepoNames(text: string): string[] {
  const names: string[] = [];
  for (const [, name] of text.matchAll(/[`"“]([\w./-]+)[`"”]/g)) {
    names.push(name);
  }
  for (const [, name] of text.matchAll(
    /(?<![\w])'([\w./-]*[./_-][\w./-]*)'(?![\w])/g
  )) {
    names.push(name);
  }
  return names;
}

function isAllowedRepoName(name: string, topRepoName: string): boolean {
  const top = topRepoName.trim();
  if (!top || top === "unknown") return false;
  if (name === top) return true;
  if (top.includes("/") && !name.includes("/")) {
    return name === top.split("/").slice(1).join("/");
  }
  return false;
}

function stripKnownRepoName(text: string, topRepoName: string): string {
  const repo = topRepoName.trim();
  if (!repo || repo === "unknown") return text;

  const candidates = repo.includes("/")
    ? [repo, repo.split("/").slice(1).join("/")]
    : [repo];

  let result = text;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const escaped = escapeRegExp(candidate);
    if (/^\d+$/.test(candidate)) {
      result = result.replace(
        new RegExp(`([\`"“'])(${escaped})([\`"”'])`, "g"),
        " "
      );
      continue;
    }
    result = result.replace(
      new RegExp(`(^|[^\\w./-])(${escaped})(?=$|[^\\w./-]|\\.(?=\\s|$))`, "g"),
      (_match, prefix: string) => `${prefix} `
    );
  }
  return result;
}

function hasBulletPoints(text: string): boolean {
  return /^\s*(?:[-*•]|\d+\.)\s/m.test(text);
}

function hasMarkdownFormatting(text: string): boolean {
  return (
    /^\s*(?:#{1,6}|>)\s/m.test(text) ||
    /\*\*|```|~~~/.test(text) ||
    /(?<!\w)__[^\s_][^_\n]*__(?!\w)/.test(text) ||
    /(?<!\w)\*[^*\s][^*\n]*\*(?!\w)/.test(text) ||
    /\[[^\]]+\]\([^)]+\)/.test(text)
  );
}

/**
 * Validates a Groq-generated AI Mentor summary against the prompt contract and
 * the exact metrics supplied to `weeklyProductivityPrompt`.
 */
export function validateAiInsightsSummary(
  summary: string,
  params: WeeklyProductivityPromptParams
): AiInsightsValidationResult {
  const reasons: string[] = [];
  const text = summary.trim();
  if (!text) {
    return { valid: false, reasons: ["empty summary"] };
  }

  if (!/[.!?।॥]["'”’)\]]*$/.test(text)) {
    reasons.push("does not end with a complete sentence");
  }

  const sentences = text.split(/[.!?।॥]+["'”’)\]]*(?:\s+|$)/).filter(Boolean);
  if (sentences.length < 2 || sentences.length > 3) {
    reasons.push(`expected 2-3 sentences, got ${sentences.length}`);
  }

  if (hasBulletPoints(text)) {
    reasons.push("contains bullet points");
  }

  if (hasMarkdownFormatting(text)) {
    reasons.push("contains markdown formatting");
  }

  const locale = params.locale ?? defaultLocale;
  if (
    locale === defaultLocale &&
    !/\byou(?:r|rs|rself|['’](?:re|ve|ll|d))?\b/i.test(text)
  ) {
    reasons.push("does not address the developer as 'you'");
  }

  for (const name of extractQuotedRepoNames(text)) {
    if (!isAllowedRepoName(name, params.topRepoName)) {
      reasons.push(`unknown repository: ${name}`);
    }
  }

  const withoutRepo = stripKnownRepoName(text, params.topRepoName);
  const withoutWindows = withoutRepo.replace(WINDOW_CONSTANT_RE, " ");

  const trendNums = supportedTrendNumbers(params.trendLabel);
  const withoutPercentages = withoutWindows.replace(
    /(\d[\d,]*(?:\.\d+)?)\s*%/g,
    (_match, rawNum: string) => {
      const pct = Number(rawNum.replace(/,/g, ""));
      if (!trendNums.has(pct)) {
        reasons.push(`unsupported percentage: ${pct}%`);
      }
      return " ";
    }
  );

  const supported = supportedNumbers(params);
  for (const n of extractNumericTokens(withoutPercentages)) {
    if (!supported.has(n)) {
      reasons.push(`unsupported number: ${n}`);
    }
  }

  if (locale === defaultLocale) {
    for (const word of withoutPercentages.toLowerCase().match(/[a-z]+/g) ??
      []) {
      const value = NUMBER_WORDS.indexOf(word) + 2;
      if (value >= 2 && !supported.has(value)) {
        reasons.push(`unsupported number: ${value}`);
      }
    }
  }

  return { valid: reasons.length === 0, reasons };
}
