/**
 * Picks the source files a Project Tutor chat question is about, and the
 * part of each file that matches it best.
 *
 * The tutor used to send the beginning of the same five files for every
 * question, so "How does authentication work?" was answered without reading
 * auth.ts. Here the question's words are compared with the file paths, and
 * then with the text of the files that were picked. The student's earlier
 * questions count at a lower weight, as they do for README sections.
 *
 * Pure and synchronous: no network, no model call, no dependencies.
 */

import {
  FOLLOW_UP_TURNS,
  FOLLOW_UP_WEIGHT,
  scaleToBest,
  tokenize,
} from "@/lib/readme-retrieval";

/** Every picked file costs one GitHub read per chat question. */
const MAX_QUESTION_FILES = 2;

/**
 * "authentication" matches "auth" and "configured" matches "config". Words
 * of up to three letters have to be equal, so "login" is not "log".
 */
function isSameWord(a: string, b: string): boolean {
  return (
    a === b ||
    (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)))
  );
}

/**
 * How well each text matches the question's words, scaled so the best text
 * scores 1. A word counts more the fewer texts have it (in a project with a
 * dashboard folder, "dashboard" says little about which file is meant), and
 * up to twice as much when a text repeats it.
 */
function scoreWords(texts: string[], question: string): number[] {
  const words = texts.map(tokenize);
  const scores = texts.map(() => 0);
  for (const asked of new Set(tokenize(question))) {
    const counts = words.map(
      (list) => list.filter((word) => isSameWord(word, asked)).length
    );
    const rarity = Math.log(1 + texts.length / counts.filter(Boolean).length);
    counts.forEach((count, i) => {
      if (count) scores[i] += (rarity * 2 * count) / (count + 1);
    });
  }
  return scaleToBest(scores);
}

function scoreTexts(
  texts: string[],
  question: string,
  earlierQuestions: readonly string[]
): number[] {
  const earlier = scoreWords(
    texts,
    earlierQuestions.slice(-FOLLOW_UP_TURNS).join("\n")
  );
  return scoreWords(texts, question).map(
    (score, i) => score + FOLLOW_UP_WEIGHT * earlier[i]
  );
}

/**
 * Files explicitly named with their extension rank first, followed by files
 * whose paths share words with the question. Between equal matches the order
 * of `paths` decides. `earlierQuestions` are the student's previous questions,
 * oldest first.
 */
export function selectQuestionFiles(
  paths: string[],
  question: string,
  earlierQuestions: readonly string[] = []
): string[] {
  const scores = scoreTexts(
    paths.map((path) => path.replace(/\.\w+$/, "")),
    question,
    earlierQuestions
  );
  // Keep filename punctuation together so auth.py cannot match old-auth.py
  // or auth.py.bak. Allow a sentence-ending period and directory prefixes.
  const filenames = new Set(
    (question.match(/[\p{L}\p{M}\p{N}_./@+$%~-]+/gu) ?? []).map((mention) =>
      mention.slice(mention.lastIndexOf("/") + 1).replace(/\.+$/, "")
    )
  );
  return paths
    .map((path, i) => {
      const filename = path.slice(path.lastIndexOf("/") + 1);
      const explicit = /\.\w+$/.test(filename) && filenames.has(filename);
      return { path, explicit, score: scores[i] };
    })
    .filter((file) => file.explicit || file.score > 0)
    .sort(
      (a, b) => Number(b.explicit) - Number(a.explicit) || b.score - a.score
    )
    .slice(0, MAX_QUESTION_FILES)
    .map((file) => file.path);
}

/**
 * At most `maxChars` of a source file: the block (text between blank lines)
 * that matches the question best and what follows it, or the beginning of
 * the file when no block matches. "[...]" marks that something comes before.
 */
export function selectSourceExcerpt(
  source: string,
  question: string,
  maxChars: number,
  earlierQuestions: readonly string[] = []
): string {
  if (source.length <= maxChars) return source;
  const starts = [
    0,
    ...Array.from(
      source.matchAll(/\n\s*\n/g),
      (gap) => gap.index + gap[0].length
    ),
  ];
  const blocks = starts.map((start, i) => source.slice(start, starts[i + 1]));
  const scores = scoreTexts(blocks, question, earlierQuestions);
  const best = scores.indexOf(Math.max(...scores));
  // Blocks right before it come along, as they often have the function's
  // name. Only up to a third of the room: buildRepoContext may shorten the
  // excerpt, and the block itself has to stay in.
  const end = starts[best] + blocks[best].length;
  const from = starts.find(
    (start) => start === starts[best] || end - start <= maxChars / 3
  );
  return (from ? `[...]\n${source.slice(from)}` : source).slice(0, maxChars);
}
