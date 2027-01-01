// @vitest-environment node
/**
 * Offline benchmark for README retrieval in Project Tutor chat (#4209).
 *
 * For each question it checks whether the README text the tutor would send
 * contains the evidence needed to answer, first with the old behaviour (the
 * opening 2,000 characters) and then with section retrieval. Questions the
 * README can't answer must not pull in unrelated sections, so the model is
 * left to say it doesn't know.
 *
 * Chat follow-ups ("Does it need Docker?" after "How do I run the
 * end-to-end tests?") are measured with and without the student's earlier
 * questions, both as "the excerpt contains the answer" and as "the
 * top-ranked section contains it".
 *
 * Runs in CI with no API key. Grounded-answer and abstention rates need a
 * live model and are not measured here.
 */
import { describe, expect, it } from "vitest";
import { buildRepoContext } from "../../../src/lib/project-tutor";
import {
  scoreSectionsWithHistory,
  selectReadmeExcerpt,
  splitReadmeSections,
  tokenize,
} from "../../../src/lib/readme-retrieval";
import {
  README_RETRIEVAL_CASES,
  SINGLE_SECTION_RETRIEVAL_CASES,
  type FollowUpQuestion,
  type RetrievalQuestion,
} from "./readme-retrieval-cases";

const BUDGET = 2000;

function baselineExcerpt(readme: string): string {
  return readme.slice(0, BUDGET);
}

function hit(excerpt: string, q: RetrievalQuestion): boolean {
  return q.evidence !== null && excerpt.includes(q.evidence);
}

const answerable = README_RETRIEVAL_CASES.flatMap((c) =>
  c.questions
    .filter((q) => q.evidence !== null)
    .map((q) => ({ readme: c.readme, name: c.name, q }))
);

const undocumented = README_RETRIEVAL_CASES.flatMap((c) =>
  c.questions
    .filter((q) => q.evidence === null)
    .map((q) => ({ readme: c.readme, name: c.name, q }))
);

describe("README retrieval benchmark (offline)", () => {
  it("uses READMEs whose late answers sit past the old 2,000 character cut", () => {
    for (const { readme, q } of answerable) {
      const at = readme.indexOf(q.evidence as string);
      expect(at, q.question).toBeGreaterThanOrEqual(0);
      if (q.kind === "late") expect(at, q.question).toBeGreaterThan(BUDGET);
    }
    for (const c of README_RETRIEVAL_CASES) {
      expect(c.questions).toHaveLength(10);
    }
  });

  it.each(answerable)(
    "finds the answer for $name: $q.question",
    ({ readme, q }) => {
      const excerpt = selectReadmeExcerpt(readme, q.question, BUDGET);
      expect(excerpt.text.length).toBeLessThanOrEqual(BUDGET);
      expect(hit(excerpt.text, q)).toBe(true);
    }
  );

  it.each(undocumented)(
    "falls back to the README opening for $name: $q.question",
    ({ readme, q }) => {
      const excerpt = selectReadmeExcerpt(readme, q.question, BUDGET);
      // Either nothing matched (the opening is sent, as before) or only a
      // little was pulled in; both leave the model nothing to make up from.
      expect(excerpt.text.length).toBeLessThanOrEqual(BUDGET);
      if (excerpt.strategy === "start") {
        expect(excerpt.text).toBe(baselineExcerpt(readme));
      }
    }
  );

  it("answers every question the opening alone answered, and every late one", () => {
    const rows = answerable.map(({ readme, q }) => ({
      kind: q.kind,
      baseline: hit(baselineExcerpt(readme), q),
      ranked: hit(selectReadmeExcerpt(readme, q.question, BUDGET).text, q),
    }));
    const rate = (key: "baseline" | "ranked", kind?: string) => {
      const pool = rows.filter((r) => !kind || r.kind === kind);
      return pool.filter((r) => r[key]).length / pool.length;
    };

    // Opening only: early answers yes, late answers never.
    expect(rate("baseline", "early")).toBe(1);
    expect(rate("baseline", "late")).toBe(0);
    // Retrieval keeps the early ones and finds the late ones.
    expect(rate("ranked", "early")).toBe(1);
    expect(rate("ranked", "late")).toBe(1);
    expect(rate("ranked")).toBeGreaterThan(rate("baseline"));
  });

  it("puts the retrieved sections into the chat context, not the analysis context", () => {
    const { readme } = README_RETRIEVAL_CASES[0];
    const repo = {
      name: "studylog",
      description: null,
      topics: [],
      languages: ["TypeScript"],
      stars: 0,
      readme,
    };
    const chat = buildRepoContext(repo, "How do I run the end-to-end tests?");
    const analyze = buildRepoContext(repo);

    expect(chat).toContain("pnpm test:e2e");
    expect(chat).toContain("sections that best match the question");
    expect(analyze).not.toContain("pnpm test:e2e");
    expect(analyze).toContain("README (excerpt):");
  });
});

const reworded = README_RETRIEVAL_CASES.flatMap((c) =>
  c.reworded.map((q) => ({ readme: c.readme, name: c.name, ...q }))
);

describe("README retrieval benchmark: everyday wording (offline)", () => {
  it("has 4 questions per README, each about a late section with other words in its heading", () => {
    for (const c of README_RETRIEVAL_CASES) {
      expect(c.reworded).toHaveLength(4);
    }
    for (const { readme, question, evidence } of reworded) {
      const holding = splitReadmeSections(readme).filter((s) =>
        s.text.includes(evidence)
      );
      expect(holding, question).toHaveLength(1);
      expect(readme.indexOf(evidence), question).toBeGreaterThan(BUDGET);
      const words = tokenize(question);
      expect(
        tokenize(holding[0].heading).filter((w) => words.includes(w)),
        question
      ).toEqual([]);
    }
  });

  // Without the topic words, none of these 8 is found.
  it.each(reworded)(
    "finds the answer for $name: $question",
    ({ readme, question, evidence }) => {
      const excerpt = selectReadmeExcerpt(readme, question, BUDGET);
      expect(excerpt.text.length).toBeLessThanOrEqual(BUDGET);
      expect(excerpt.text).toContain(evidence);
    }
  );
});

const followUps = README_RETRIEVAL_CASES.flatMap((c) =>
  c.followUps.map((f) => ({ readme: c.readme, name: c.name, f }))
);

/** The excerpt sent for a follow-up, with or without the earlier questions. */
function followUpExcerpt(
  readme: string,
  f: FollowUpQuestion,
  history: boolean
) {
  return selectReadmeExcerpt(
    readme,
    f.question,
    BUDGET,
    history ? f.earlier : []
  );
}

/** The highest-scoring section, or null when nothing matches. */
function topSection(readme: string, f: FollowUpQuestion, history: boolean) {
  const sections = splitReadmeSections(readme);
  const scores = scoreSectionsWithHistory(
    sections,
    f.question,
    history ? f.earlier : []
  );
  const best = Math.max(...scores);
  return best > 0 ? sections[scores.indexOf(best)] : null;
}

describe("README retrieval benchmark: chat follow-ups (offline)", () => {
  it("has 8 follow-ups and 3 changes of topic per README, each answered by one section", () => {
    for (const c of README_RETRIEVAL_CASES) {
      const kinds = c.followUps.map((f) => f.kind);
      expect(kinds.filter((k) => k === "follow-up")).toHaveLength(8);
      expect(kinds.filter((k) => k === "topic-switch")).toHaveLength(3);
      for (const f of c.followUps) {
        const holding = splitReadmeSections(c.readme).filter((s) =>
          s.text.includes(f.evidence)
        );
        expect(holding, f.question).toHaveLength(1);
      }
    }
  });

  it.each(followUps)(
    "finds the answer for $name: $f.question (after $f.earlier)",
    ({ readme, f }) => {
      const excerpt = followUpExcerpt(readme, f, true);
      expect(excerpt.text.length).toBeLessThanOrEqual(BUDGET);
      expect(excerpt.text).toContain(f.evidence);
    }
  );

  it("never loses an answer the current question found on its own", () => {
    for (const { readme, f } of followUps) {
      if (followUpExcerpt(readme, f, false).text.includes(f.evidence)) {
        expect(followUpExcerpt(readme, f, true).text, f.question).toContain(
          f.evidence
        );
      }
    }
  });

  it("keeps the new topic's best section on top after a change of topic", () => {
    for (const { readme, f } of followUps) {
      if (f.kind !== "topic-switch") continue;
      expect(topSection(readme, f, true), f.question).toEqual(
        topSection(readme, f, false)
      );
      expect(topSection(readme, f, true)?.text, f.question).toContain(
        f.evidence
      );
    }
  });

  it("puts the answer in the excerpt and in the top section more often", () => {
    const pool = followUps.filter(({ f }) => f.kind === "follow-up");
    const rate = (hit: (readme: string, f: FollowUpQuestion) => boolean) =>
      pool.filter(({ readme, f }) => hit(readme, f)).length / pool.length;

    const inExcerpt = (history: boolean) =>
      rate((readme, f) =>
        followUpExcerpt(readme, f, history).text.includes(f.evidence)
      );
    const onTop = (history: boolean) =>
      rate((readme, f) =>
        Boolean(topSection(readme, f, history)?.text.includes(f.evidence))
      );

    // 13/16 -> 16/16 in the excerpt; 8/16 -> 14/16 in the top section.
    expect(inExcerpt(true)).toBe(1);
    expect(inExcerpt(true)).toBeGreaterThan(inExcerpt(false));
    expect(onTop(true)).toBeGreaterThanOrEqual(0.75);
    expect(onTop(true)).toBeGreaterThan(onTop(false));
  });
});

describe("README text for the analysis and the interview questions (offline)", () => {
  const { readme } = README_RETRIEVAL_CASES[1];
  const repo = {
    name: "queuekit",
    description: null,
    topics: [],
    languages: ["Python"],
    stars: 0,
    readme,
  };
  // The last sentence of "Design notes", which the opening cuts off.
  const evidence = "speed up again as soon as a job appears.";

  it("has the whole architecture section that the opening cuts off", () => {
    expect(baselineExcerpt(readme)).toContain("Design notes");
    expect(baselineExcerpt(readme)).not.toContain(evidence);

    const context = buildRepoContext(repo);
    expect(context).toContain("README (opening and main sections");
    expect(context).toContain("QueueKit is ");
    expect(context).toContain("Retries with exponential backoff");
    expect(context).toContain(evidence);
  });

  it("does not change what chat gets", () => {
    const chat = buildRepoContext(repo, "How do I run the tests?");
    expect(chat).toContain("sections that best match the question");
    // Nothing in the README matches, so chat falls back to the opening.
    const unmatched = buildRepoContext(repo, "Is it any good?");
    expect(unmatched).toContain("README (excerpt):");
    expect(unmatched).not.toContain(evidence);
  });
});

describe("README retrieval benchmark: single-section and headingless READMEs (offline)", () => {
  it.each(SINGLE_SECTION_RETRIEVAL_CASES)(
    "retrieves late answers and follow-ups for $name",
    ({ readme, question, evidence, followUp, undocumentedQuestion }) => {
      expect(readme.indexOf(evidence)).toBeGreaterThan(BUDGET);
      expect(baselineExcerpt(readme)).not.toContain(evidence);

      const excerpt = selectReadmeExcerpt(readme, question, BUDGET);
      expect(excerpt.strategy).toBe("ranked");
      expect(excerpt.sectionIndexes).toEqual([0]);
      expect(excerpt.text.length).toBeLessThanOrEqual(BUDGET);
      expect(excerpt.text).toContain(evidence);

      const aloneFollowUp = selectReadmeExcerpt(
        readme,
        followUp.question,
        BUDGET
      );
      expect(aloneFollowUp.strategy).toBe("start");
      expect(aloneFollowUp.text).not.toContain(followUp.evidence);

      const followUpExcerpt = selectReadmeExcerpt(
        readme,
        followUp.question,
        BUDGET,
        followUp.earlier
      );
      expect(followUpExcerpt.strategy).toBe("ranked");
      expect(followUpExcerpt.text.length).toBeLessThanOrEqual(BUDGET);
      expect(followUpExcerpt.text).toContain(followUp.evidence);

      const unmatched = selectReadmeExcerpt(
        readme,
        undocumentedQuestion,
        BUDGET
      );
      expect(unmatched).toEqual({
        text: baselineExcerpt(readme),
        strategy: "start",
        sectionIndexes: [],
      });

      const repo = {
        name: "fixture",
        description: null,
        topics: [],
        languages: ["TypeScript"],
        stars: 0,
        readme,
      };
      const chatContext = buildRepoContext(repo, question);
      expect(chatContext).toContain("sections that best match the question");
      expect(chatContext).toContain(evidence);

      const unmatchedContext = buildRepoContext(repo, undocumentedQuestion);
      expect(unmatchedContext).toContain("README (excerpt):");
      expect(unmatchedContext).not.toContain(evidence);
    }
  );
});
