/**
 * Picks the parts of a README that answer a Project Tutor chat question.
 *
 * The tutor used to send the first 2,000 characters of every README, so a
 * question about setup, testing or deployment missed the answer whenever it
 * sat further down. Here the README is split into sections by heading, each
 * section is scored against the question with BM25, and the best sections
 * fill the same character budget. Questions rarely use a heading's own words,
 * so sections about the question's topic count as matches as well ("How do I
 * set it up?" finds "Quick Start"). The student's earlier questions count too,
 * at a lower weight, so a follow-up such as "How do I stop it?" keeps the
 * section the conversation is about. When nothing in the README matches,
 * the opening of the README is used, as before.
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
  /** Heading level, 1 to 6; 0 for text before any heading. */
  level: number;
  /** The section as written, heading line included. */
  text: string;
  /** Position of the section in the README, starting at 0. */
  index: number;
}

export interface ReadmeExcerpt {
  text: string;
  /**
   * "start" when the opening of the README was used, "ranked" for the sections
   * that match a question, "overview" for the opening and the main sections.
   */
  strategy: "start" | "ranked" | "overview";
  /** Indexes of the sections used, in README order. Empty for "start". */
  sectionIndexes: number[];
}

const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const INDENTED_CODE = /^(?: {4}| {0,3}\t)/;
const LIST_QUOTE_OR_TABLE = /^ {0,3}(?:[>|]|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$))/;
// CommonMark fences: a backtick opener's info string has no backticks, so a
// one-line ```npm install``` is an inline code span, not a fence. A closing
// fence is the marker alone, so ```bash inside a block does not end it.
const FENCE_OPEN = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// An HTML heading on one line, as many READMEs write them (for centring or
// anchors): <h2>Install</h2>, <h2 id="setup">Setup</h2>,
// <h3><a name="faq"></a>FAQ</h3>.
const HTML_HEADING = /^ {0,3}<h([1-6])(?:\s[^>]*)?>(.*)<\/h\1>[ \t]*$/i;

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * The text of an HTML heading's content: tags removed, the common entities
 * decoded. "" for a heading with no text, such as a logo inside an <h1>.
 * The result is plain text: tags are removed until none are left (one pass
 * would turn "<scr<b>ipt>" into "<script>"), and any "<" or ">" still there
 * afterwards, including from &lt; and &gt;, is dropped. Headings are only
 * ranked as words, so the brackets carry nothing.
 */
function htmlHeadingText(inner: string): string {
  let text = inner;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^<>]*>/g, "");
  } while (text !== previous);
  return text
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, name: string) => {
      return HTML_ENTITIES[name.toLowerCase()];
    })
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits a README into sections at Markdown headings (`#` style, and `===` /
 * `---` underlines) and at one-line HTML headings (`<h2>Install</h2>`).
 * Lines inside fenced code blocks are never treated as headings, so a shell
 * comment such as `# install deps` stays in its section. Fences follow
 * CommonMark, the way GitHub renders the README.
 */
export function splitReadmeSections(readme: string): ReadmeSection[] {
  const lines = readme.replace(/\r\n?/g, "\n").split("\n");
  const sections: ReadmeSection[] = [];
  let heading = "";
  let level = 0;
  let buffer: string[] = [];
  let fence: string | null = null;

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) sections.push({ heading, level, text, index: sections.length });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) {
        fence = null;
      }
      buffer.push(line);
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      fence = open[1];
      buffer.push(line);
      continue;
    }

    // An HTML heading with no text (a logo in an <h1>) stays in its section.
    const html = HTML_HEADING.exec(line);
    const htmlText = html ? htmlHeadingText(html[2]) : "";
    if (html && htmlText) {
      flush();
      heading = htmlText;
      level = Number(html[1]);
      buffer = [line];
      continue;
    }

    const atx = ATX_HEADING.exec(line);
    if (atx) {
      flush();
      heading = atx[2].trim();
      level = atx[1].length;
      buffer = [line];
      continue;
    }

    // A Setext underline applies to paragraph text. Keep list items, quotes,
    // table rows, and indented code in the current section.
    const next = lines[i + 1];
    if (
      line.trim() &&
      next !== undefined &&
      SETEXT_UNDERLINE.test(next) &&
      !INDENTED_CODE.test(line) &&
      !LIST_QUOTE_OR_TABLE.test(line)
    ) {
      flush();
      heading = line.trim();
      level = next.includes("=") ? 1 : 2;
      buffer = [line, next];
      i += 1;
      continue;
    }

    buffer.push(line);
  }
  flush();
  return sections;
}

/** Level of the README's title, a single top-level heading. 0 without one. */
function titleLevel(sections: ReadmeSection[]): number {
  const top = Math.min(...sections.map((s) => s.level || Infinity));
  // An H1 can follow badges or a logo. A lower-level heading is a title
  // only at the start, otherwise a lone "## Quickstart" loses its topic.
  if (top > 1 && sections[0]?.level !== top) return 0;
  return sections.filter((s) => s.level === top).length === 1 ? top : 0;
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
  return (
    text
      .normalize("NFKC")
      // Emoji variation selectors and the keycap mark are \p{M}; dropped so an
      // emoji before a word ("⚡️Quick") does not stick to it.
      .replace(/[\uFE0E\uFE0F\u20E3]/g, "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      // Split XML|Parser after at least two capitals, leaving OAuth and APIs intact.
      .replace(/([A-Z]{2})([A-Z](?!s\b)[a-z])/g, "$1 $2")
      .toLowerCase()
      // Match C++ and C# before a plain word would consume just the "c".
      .match(/c(?:\+\+|#)|[\p{L}\p{M}\p{N}]+/gu)
      ?.filter((w) => w.length > 1 && !STOPWORDS.has(w))
      .map(stem) ?? []
  );
}

const K1 = 1.2;
const B = 0.75;
/** Heading words count this many extra times: a heading names its topic. */
const HEADING_WEIGHT = 2;

/**
 * Words that questions and headings use for the same README topic, one topic
 * per line. Without them "How do I set it up?" misses "Quick Start" and
 * "Where is it hosted?" misses "Deployment". "up" is there for "set it up",
 * because "set" is also in headings such as "Data set".
 */
const TOPICS = [
  "install installation setup up start quickstart run launch local locally clone prerequisite",
  "architecture structure design layout organise organize component module internally",
  "stack tech technical technology framework library built tool language",
  "feature functionality capability highlight offer",
  "deploy deployment host production",
  "environment env configure configuration config setting variable",
  "api endpoint route",
  "limitation limit weakness drawback caveat issue",
  "future roadmap plan improve improvement enhancement extend",
].map((words) => new Set(tokenize(words)));

/** Just below the best word match, so the question's own words come first. */
const TOPIC_SCORE = 0.99;
/** Lower when the question names a section: "How do I run the importer?". */
const TOPIC_SCORE_IF_NAMED = 0.25;
/**
 * For sections off the topic that only have its words in passing: "built from
 * your activity" is not about what the project is built with.
 */
const MENTION_WEIGHT = 0.9;

/**
 * Score of every section against the question, in section order: its BM25
 * score, or almost the best one when the section is on the question's topic.
 * Sections that share neither a word nor a topic with the question score 0.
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

  const scores = docs.map((d) =>
    queryTerms.reduce((score, term) => {
      const tf = d.counts.get(term) ?? 0;
      if (!tf) return score;
      const norm = tf + K1 * (1 - B + (B * d.length) / avgLength);
      return score + (idf.get(term) ?? 0) * ((tf * (K1 + 1)) / norm);
    }, 0)
  );

  const topics = TOPICS.filter((topic) => queryTerms.some((t) => topic.has(t)));
  const onTopic = (word: string) => topics.some((topic) => topic.has(word));
  const otherTerms = queryTerms.filter((term) => !onTopic(term));

  // The title is no topic: a README called "Config Loader" is not all about
  // configuration.
  const title = titleLevel(sections);
  const headings = sections.map((s) =>
    s.level === title ? [] : tokenize(s.heading)
  );

  const namesSection = otherTerms.some((term) =>
    headings.some((heading) => heading.includes(term))
  );
  const topicScore =
    (Math.max(...scores) || 1) *
    (namesSection ? TOPIC_SCORE_IF_NAMED : TOPIC_SCORE);

  // Sub-sections are on their parent's topic. This is that parent's level.
  let parent = Infinity;
  return scores.map((score, i) => {
    const { level } = sections[i];
    if (level <= parent) parent = headings[i].some(onTopic) ? level : Infinity;
    if (parent < Infinity) return Math.max(score, topicScore);
    return otherTerms.some((term) => docs[i].counts.has(term))
      ? score
      : score * MENTION_WEIGHT;
  });
}

/** How many of the student's earlier chat questions inform retrieval. */
export const FOLLOW_UP_TURNS = 2;
/** Weight of the earlier questions next to the current one (which has 1). */
export const FOLLOW_UP_WEIGHT = 0.5;

/** Scores divided by the largest, so the best section scores 1. */
export function scaleToBest(scores: number[]): number[] {
  const best = Math.max(0, ...scores);
  return best > 0 ? scores.map((s) => s / best) : scores;
}

/**
 * Section scores for a chat question, using the student's earlier questions
 * to resolve follow-ups. After "How do I start a worker?", "How many should
 * I run on each machine?" should find the workers section, not one that
 * happens to mention machines; and "How do I stop it?" shares no word with
 * the README at all, so on its own it would get the README opening.
 *
 * Each query's BM25 scores are scaled so its best section scores 1, because
 * raw scores from different queries are not comparable; the earlier
 * questions then count FOLLOW_UP_WEIGHT. A section the current question
 * does not match can therefore never outrank its best match, so a change of
 * topic still gets the new topic first, and the earlier one only breaks
 * near-ties and fills leftover room.
 *
 * Only the student's own questions are used, never the tutor's replies: a
 * reply is model output, long enough to swamp the term counts, and can
 * repeat a wrong guess back into retrieval. With no earlier questions the
 * scores are exactly scoreSections(sections, question).
 */
export function scoreSectionsWithHistory(
  sections: ReadmeSection[],
  question: string,
  earlierQuestions: readonly string[] = []
): number[] {
  const current = scoreSections(sections, question);
  const earlier = earlierQuestions
    .filter((q) => q.trim())
    .slice(-FOLLOW_UP_TURNS);
  if (!earlier.length) return current;

  const previous = scaleToBest(scoreSections(sections, earlier.join("\n")));
  return scaleToBest(current).map(
    (score, i) => score + FOLLOW_UP_WEIGHT * previous[i]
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
 * Preserve the usual opening unless truncation would remove every matched
 * term. In that case keep a short introduction and a later matching passage.
 */
function cutRankedSection(
  section: ReadmeSection,
  max: number,
  question: string,
  earlierQuestions: readonly string[]
): string {
  const { text, heading } = section;
  const opening = cutAtBoundary(text, max);
  if (text.length <= max) return opening;

  // A heading helps rank a section, but is not evidence from its body.
  const firstBreak = text.indexOf("\n");
  const bodyStart = heading
    ? firstBreak === -1
      ? text.length
      : firstBreak + 1
    : 0;
  const body = text.slice(bodyStart);

  const matches = (value: string, terms: ReadonlySet<string>) =>
    tokenize(value).some((term) => terms.has(term));
  let terms = new Set(tokenize(question));
  if (!matches(text, terms)) {
    terms = new Set(
      tokenize(
        earlierQuestions
          .filter((q) => q.trim())
          .slice(-FOLLOW_UP_TURNS)
          .join("\n")
      )
    );
  }
  if (matches(opening.slice(bodyStart), terms) || !terms.size) return opening;

  const intro = cutAtBoundary(text, Math.min(200, Math.floor(max / 4)));
  const room = max - intro.length - SECTION_GAP.length;
  if (room <= 0) return opening;

  // Keep a little context before the first matching word, including when
  // the word is far into a single long Markdown line.
  for (const word of body.matchAll(/\S+/g)) {
    if (!matches(word[0], terms)) continue;
    const wordStart = bodyStart + (word.index ?? 0);
    // A whitespace-free JSON line can contain many tokens. Anchor to the
    // matching token inside the run, rather than the start of the run.
    const matchingPart = [...word[0].matchAll(/[\p{L}\p{M}\p{N}]+/gu)].find(
      (part) => matches(part[0], terms)
    );
    const at = wordStart + (matchingPart?.index ?? 0);
    if (at < intro.length) continue;
    const lineStart = text.lastIndexOf("\n", at) + 1;
    const offset = Math.max(lineStart, intro.length, at - Math.floor(room / 4));
    const boundary = text.indexOf(" ", offset);
    const start =
      offset === lineStart
        ? offset
        : boundary >= 0 && boundary < at
          ? boundary + 1
          : at > wordStart
            ? offset
            : at;
    const passage = cutAtBoundary(text.slice(start), room);
    if (matches(passage, terms)) return intro + SECTION_GAP + passage;
  }

  return opening;
}

/**
 * The README text to send for a question, at most `budget` characters.
 *
 * - No question, a README that already fits, or no section that shares a
 *   word or a topic with the question or the earlier questions: the opening
 *   `budget` characters, unchanged.
 * - Otherwise the highest-scoring sections, cut to fit, then the README's
 *   opening section if room is left (it usually names the project), all in
 *   README order and separated by SECTION_GAP. For an oversized ranked
 *   section, keep a later matching passage if its opening misses the query.
 *
 * `earlierQuestions` are the student's previous chat questions, oldest
 * first (see scoreSectionsWithHistory).
 */
export function selectReadmeExcerpt(
  readme: string,
  question: string | undefined,
  budget: number,
  earlierQuestions: readonly string[] = []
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
  if (!sections.length) return start;
  const scores = scoreSectionsWithHistory(sections, question, earlierQuestions);

  const ranked = sections
    .map((section, i) => ({ section, score: scores[i] }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.section.index - b.section.index);
  if (!ranked.length) return start;

  if (sections.length === 1) {
    const section = sections[0];
    const excerpt = cutRankedSection(
      section,
      budget,
      question,
      earlierQuestions
    );
    // Keep the exact opening when no later passage was pulled (for example,
    // when the match is already in the opening or only in the title heading).
    if (excerpt === cutAtBoundary(section.text, budget)) return start;
    return {
      text: excerpt.slice(0, budget),
      strategy: "ranked",
      sectionIndexes: [0],
    };
  }

  const chosen = new Map<number, string>();
  const used = () =>
    [...chosen.values()].reduce((sum, t) => sum + t.length, 0) +
    Math.max(0, chosen.size - 1) * SECTION_GAP.length;

  const add = (section: ReadmeSection, useRankedExcerpt = false) => {
    if (chosen.has(section.index)) return;
    const room = budget - used() - (chosen.size ? SECTION_GAP.length : 0);
    if (room < Math.min(MIN_PIECE_CHARS, section.text.length)) return;
    chosen.set(
      section.index,
      useRankedExcerpt
        ? cutRankedSection(section, room, question, earlierQuestions)
        : cutAtBoundary(section.text, room)
    );
  };

  for (const { section } of ranked) add(section, true);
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

/** What the analysis and the interview questions cover, by section heading. */
const OVERVIEW_TOPICS = [
  /\b(?:features?|capabilities|highlights|what it does(?! not))\b/i,
  // Not every "stack" or "design": "A full-stack app", "Design system".
  /\b(?:tech|technologies|technology stack|built with)\b|^\W*stack\W*$/i,
  /\b(?:architecture|structure|layout|system design|design (?:decisions|choices|notes)|how it works)\b/i,
];

/**
 * The README text for the analysis and the interview questions, at most
 * `budget` characters. There is no question to search with, but both are about
 * the features, the tech stack and the architecture, and most READMEs explain
 * those after a long introduction. So this is a shorter opening and the first
 * section about each of them, with its sub-sections, separated by SECTION_GAP.
 *
 * A README that fits, has no such section, or has them all in its opening
 * `budget` characters gets those characters, unchanged.
 */
export function selectReadmeOverview(
  readme: string,
  budget: number
): Pick<ReadmeExcerpt, "text" | "strategy"> {
  const start = { text: readme.slice(0, budget), strategy: "start" } as const;
  if (readme.length <= budget) return start;

  const sections = splitReadmeSections(readme);
  const title = titleLevel(sections);
  const found = new Map<RegExp, ReadmeSection[]>();
  let current: ReadmeSection[] = [];
  for (const section of sections) {
    if (current.length && section.level > current[0].level) {
      current.push(section);
      continue;
    }
    current = [];
    const topic = OVERVIEW_TOPICS.find(
      (t) => !found.has(t) && t.test(section.heading)
    );
    if (topic && section.level !== title) {
      current = [section];
      found.set(topic, current);
    }
  }
  const main = [...found.values()].flat();
  if (main.every((s) => start.text.includes(s.text))) return start;

  const pieces = [sections.slice(0, main[0].index), ...found.values()]
    .map((part) => part.map((s) => s.text).join("\n\n"))
    .filter(Boolean);
  // Equal shares, shortest first: what a short piece doesn't need goes to the
  // longer ones.
  let room = budget - (pieces.length - 1) * SECTION_GAP.length;
  [...pieces.keys()]
    .sort((a, b) => pieces[a].length - pieces[b].length)
    .forEach((i, done) => {
      const share = Math.floor(room / (pieces.length - done));
      pieces[i] = cutAtBoundary(pieces[i], share);
      room -= pieces[i].length;
    });
  return {
    text: pieces.join(SECTION_GAP).slice(0, budget),
    strategy: "overview",
  };
}
