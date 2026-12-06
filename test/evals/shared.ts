import { sanitizePromptText } from "../../src/lib/ai-prompts";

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

export function extractDigits(text: string): number[] {
  return (text.match(/\d[\d,]*(\.\d+)?/g) ?? []).map((n) =>
    Number(n.replace(/,/g, ""))
  );
}

export function statedNumbers(text: string): number[] {
  const digits = extractDigits(text);
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? [])
    .map((w) => NUMBER_WORDS.indexOf(w) + 2)
    .filter((n) => n >= 2);
  return [...digits, ...words];
}

function repoTokenVariants(topRepoName: string): string[] {
  const sanitized = sanitizePromptText(topRepoName, 120);
  const leadingSlug = sanitized.match(/^[\w.-]+\/[\w.-]+/)?.[0] ?? "";
  return [
    topRepoName,
    sanitized,
    leadingSlug,
    topRepoName.split("/").pop() ?? "",
    sanitized.split("/").pop() ?? "",
    leadingSlug.split("/").pop() ?? "",
  ].filter(Boolean);
}

export function buildAllowedRepoNames(topRepoName: string): Set<string> {
  return new Set(repoTokenVariants(topRepoName));
}

export function stripRepoTokens(text: string, topRepoName: string): string {
  let out = text;
  // Strip longer variants first so leadingSlug cannot leave trailing suffixes orphaned.
  const candidates = [...new Set(repoTokenVariants(topRepoName))].sort(
    (a, b) => b.length - a.length
  );
  for (const candidate of candidates) {
    out = out.split(candidate).join(" ");
  }
  return out;
}

export function findUnsupportedNumbers(
  text: string,
  supported: Set<number>
): string[] {
  const failures: string[] = [];
  for (const n of statedNumbers(text)) {
    if (!supported.has(n)) {
      failures.push(`unsupported number: ${n}`);
    }
  }
  return failures;
}

export function findUnknownRepos(text: string, topRepoName: string): string[] {
  const allowed = buildAllowedRepoNames(topRepoName);
  const failures: string[] = [];
  for (const [, name] of text.matchAll(/[`"“]([\w./-]+)[`"”]/g)) {
    if (!allowed.has(name)) {
      failures.push(`unknown repository: ${name}`);
    }
  }
  return failures;
}

export function hasMarkdownOrBullets(text: string): boolean {
  return /^\s*([-*•#]|\d+\.)\s|\*\*|`{3}|\[[^\]]+\]\(/m.test(text);
}

export function addressesDeveloper(text: string): boolean {
  return /\byou(r|'re|'ve)?\b/i.test(text);
}
