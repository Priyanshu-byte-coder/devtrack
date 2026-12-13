/**
 * Picks the parts of a README that answer a Project Tutor chat question.
 *
 * The tutor used to send the first 2,000 characters of every README, so a
 * question about setup, testing or deployment missed the answer whenever it
 * sat further down. Here the README is split into sections by heading, each
 * section is scored against the question with BM25, and the best sections
 * fill the same character budget. When nothing in the README matches the
 * question, the opening of the README is used, as before.
 *
 * Pure and synchronous: no network, no model call, no dependencies.
 */

/** How much of the README the route reads before choosing sections. */
export const README_SOURCE_CHARS = 30_000;

/** Placed between sections that were not next to each other. */
export const SECTION_GAP = "\n\n[...]\n\n";

export interface ReadmeSection {
  /** Heading text without the leading #s; "" for text before any heading. */
  heading: string;
  /** The section as written, heading line included. */
  text: string;
  /** Position of the section in the README, starting at 0. */
  index: number;
}

export interface ReadmeExcerpt {
  text: string;
  /** "start" when the opening of the README was used, "ranked" otherwise. */
  strategy: "start" | "ranked";
  /** Indexes of the sections used, in README order. Empty for "start". */
  sectionIndexes: number[];
}

const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Splits a README into sections at Markdown headings (`#` style, and `===` /
 * `---` underlines). Lines inside fenced code blocks are never treated as
 * headings, so a shell comment such as `# install deps` stays in its section.
 */
export function splitReadmeSections(readme: string): ReadmeSection[] {
  const lines = readme.replace(/\r\n?/g, "\n").split("\n");
  const sections: ReadmeSection[] = [];
  let heading = "";
  let buffer: string[] = [];
  let fence: string | null = null;

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) sections.push({ heading, text, index: sections.length });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null;
      }
      buffer.push(line);
      continue;
    }
    if (fence !== null) {
      buffer.push(line);
      continue;
    }

    const atx = ATX_HEADING.exec(line);
    if (atx) {
      flush();
      heading = atx[2].trim();
      buffer = [line];
      continue;
    }

    // A setext heading is a non-blank line followed by === or ---. A line of
    // dashes after a blank line is a horizontal rule, not a heading.
    const next = lines[i + 1];
    if (
      line.trim() &&
      next !== undefined &&
      SETEXT_UNDERLINE.test(next) &&
      !/^\s*[-*+]\s/.test(line) &&
      !/^\s*\|/.test(line)
    ) {
      flush();
      heading = line.trim();
      buffer = [line, next];
      i += 1;
      continue;
    }

    buffer.push(line);
  }
  flush();
  return sections;
}

const STOPWORDS = new Set(
  (
    "a an and are as at be by can could do does did for from how i if in " +
    "into is it its me my of on or our should so that the their them then " +
    "there these this to was we what when where which who why will with " +
    "would you your about any get got have has use using used project repo " +
    "repository readme"
  ).split(" ")
);

/** "runn" → "run", "stopp" → "stop"; "install" and "pass" keep theirs. */
function undouble(word: string): string {
  return /([^aeiouylsz])\1$/.test(word) ? word.slice(0, -1) : word;
}

const HAS_VOWEL = /[aeiouy]/;

/**
 * Light suffix stripping so a word and its plural, -ed and -ing forms match:
 * "run"/"runs"/"running", "file"/"files", "configure"/"configured".
 *
 * Runs in steps: plural, then -ed/-ing, then a final "e". Dropping the "e"
 * last gives "file" and "files" the same stem ("fil"), which stripping "-es"
 * from every plural did not.
 */
function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) {
    w = w.slice(0, -1);
  }

  // "string" and "speed" are not -ing/-ed forms: keep them whole.
  if (w.length > 5 && w.endsWith("ing") && HAS_VOWEL.test(w.slice(0, -3))) {
    w = undouble(w.slice(0, -3));
  } else if (
    w.length > 4 &&
    w.endsWith("ed") &&
    !w.endsWith("eed") &&
    HAS_VOWEL.test(w.slice(0, -2))
  ) {
    w = undouble(w.slice(0, -2));
  }

  return w.length > 3 && w.endsWith("e") ? w.slice(0, -1) : w;
}

/** Lower-cased word stems, without stop words. Splits camelCase and paths. */
export function tokenize(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map(stem);
}

const K1 = 1.2;
const B = 0.75;
/** Heading words count this many extra times: a heading names its topic. */
const HEADING_WEIGHT = 2;

/**
 * BM25 score of every section against the question, in section order.
 * Sections that share no word with the question score 0.
 */
export function scoreSections(
  sections: ReadmeSection[],
  question: string
): number[] {
  const queryTerms = [...new Set(tokenize(question))];
  if (!queryTerms.length || !sections.length) return sections.map(() => 0);

  const docs = sections.map((s) => {
    const headingTokens = tokenize(s.heading);
    const tokens = tokenize(s.text);
    for (let i = 0; i < HEADING_WEIGHT; i += 1) tokens.push(...headingTokens);
    const counts = new Map<string, number>();
    for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { length: tokens.length, counts };
  });
  const avgLength =
    docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;

  const idf = new Map<string, number>();
  for (const term of queryTerms) {
    const df = docs.filter((d) => d.counts.has(term)).length;
    idf.set(term, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)));
  }

  return docs.map((d) =>
    queryTerms.reduce((score, term) => {
      const tf = d.counts.get(term) ?? 0;
      if (!tf) return score;
      const norm = tf + K1 * (1 - B + (B * d.length) / avgLength);
      return score + (idf.get(term) ?? 0) * ((tf * (K1 + 1)) / norm);
    }, 0)
  );
}

/** Smallest piece of a section worth sending; shorter leftovers are dropped. */
const MIN_PIECE_CHARS = 200;

function cutAtBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "));
  return (lastBreak > max * 0.6 ? cut.slice(0, lastBreak + 1) : cut).trimEnd();
}

/**
 * The README text to send for a question, at most `budget` characters.
 *
 * - No question, a README that already fits, or no section that shares a
 *   word with the question: the opening `budget` characters, unchanged.
 * - Otherwise the highest-scoring sections, cut to fit, then the README's
 *   opening section if room is left (it usually names the project), all in
 *   README order and separated by SECTION_GAP.
 */
export function selectReadmeExcerpt(
  readme: string,
  question: string | undefined,
  budget: number
): ReadmeExcerpt {
  const start: ReadmeExcerpt = {
    text: readme.slice(0, budget),
    strategy: "start",
    sectionIndexes: [],
  };
  if (!question?.trim() || readme.length <= budget || budget <= 0) {
    return start;
  }

  const sections = splitReadmeSections(readme);
  if (sections.length < 2) return start;
  const scores = scoreSections(sections, question);

  const ranked = sections
    .map((section, i) => ({ section, score: scores[i] }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.section.index - b.section.index);
  if (!ranked.length) return start;

  const chosen = new Map<number, string>();
  const used = () =>
    [...chosen.values()].reduce((sum, t) => sum + t.length, 0) +
    Math.max(0, chosen.size - 1) * SECTION_GAP.length;

  const add = (section: ReadmeSection) => {
    if (chosen.has(section.index)) return;
    const room = budget - used() - (chosen.size ? SECTION_GAP.length : 0);
    if (room < Math.min(MIN_PIECE_CHARS, section.text.length)) return;
    chosen.set(section.index, cutAtBoundary(section.text, room));
  };

  for (const { section } of ranked) add(section);
  add(sections[0]);

  const indexes = [...chosen.keys()].sort((a, b) => a - b);
  let text = "";
  indexes.forEach((index, i) => {
    const adjacent = i > 0 && indexes[i - 1] === index - 1;
    text += i === 0 ? "" : adjacent ? "\n\n" : SECTION_GAP;
    text += chosen.get(index);
  });
  return {
    text: text.slice(0, budget),
    strategy: "ranked",
    sectionIndexes: indexes,
  };
}
