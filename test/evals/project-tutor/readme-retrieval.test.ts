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
 * Runs in CI with no API key. Grounded-answer and abstention rates need a
 * live model and are not measured here.
 */
import { describe, expect, it } from "vitest";
import { buildRepoContext } from "../../../src/lib/project-tutor";
import { selectReadmeExcerpt } from "../../../src/lib/readme-retrieval";
import {
  README_RETRIEVAL_CASES,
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
