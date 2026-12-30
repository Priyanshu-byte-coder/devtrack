/**
 * Tests for src/lib/personality-analysis.ts
 *
 * Coverage
 * --------
 * computePersonalityDimensions  -- Night Owl / Early Bird / 9-to-5, Sprinter / Marathoner,
 *                                    Solo Coder / Team Player / Open Source Hero, scores
 * buildFallbackReport           -- archetype selection, tagline, description, strengths, funFact
 * hasEnoughActivityForPersonality -- minimum commits and active days in the window
 */

import { describe, it, expect } from "vitest";
import {
  computePersonalityDimensions,
  buildFallbackReport,
  hasEnoughActivityForPersonality,
  MIN_PERSONALITY_ACTIVE_DAYS,
  MIN_PERSONALITY_COMMITS,
} from "../src/lib/personality-analysis";
import type { PersonalityInputMetrics } from "../src/lib/personality-analysis";

function makeMetrics(
  overrides: Partial<PersonalityInputMetrics> = {}
): PersonalityInputMetrics {
  return {
    timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 0 },
    totalCommits: 100,
    activeDays: 50,
    longestStreak: 10,
    currentStreak: 5,
    prsMerged: 3,
    prsOpen: 2,
    avgMergeTimeDays: 1,
    topRepoName: "my-repo",
    repoCount: 2,
    commitsByDay: [],
    ...overrides,
  };
}

function makeCommitsByDay(counts: number[]) {
  return counts.map((count, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, "0")}`,
    count,
  }));
}

describe("computePersonalityDimensions", () => {
  // The prompt says "after 9pm" / "before 9am" (#4356); edgeHours measures exactly that.
  it("does not label a 9am-noon developer Early Bird when edgeHours is present", () => {
    // 30 commits at 9-11am land in the 6-12 morning block, but none are before 9am.
    const dims = computePersonalityDimensions(
      makeMetrics({
        timeBlocks: { morning: 30, afternoon: 5, evening: 0, night: 0 },
        edgeHours: { before9am: 0, after9pm: 0 },
      })
    );
    expect(dims.workingStyle).toBe("9-to-5 Developer");
    expect(dims.morningCommitPct).toBe(0);
  });

  it("labels a 9-10pm developer Night Owl when edgeHours is present", () => {
    // 15 commits at 9pm fall in the 18-22 evening block, not night.
    const dims = computePersonalityDimensions(
      makeMetrics({
        timeBlocks: { morning: 0, afternoon: 15, evening: 15, night: 0 },
        edgeHours: { before9am: 0, after9pm: 15 },
      })
    );
    expect(dims.workingStyle).toBe("Night Owl");
    expect(dims.nightCommitPct).toBe(50);
  });

  it("counts 5am commits as before 9am, not night", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({
        timeBlocks: { morning: 20, afternoon: 5, evening: 0, night: 10 },
        edgeHours: { before9am: 30, after9pm: 0 },
      })
    );
    expect(dims.workingStyle).toBe("Early Bird");
    expect(dims.nightCommitPct).toBe(0);
    expect(dims.morningCommitPct).toBe(86);
  });

  it.each([
    [9, 17, 0, "9-to-5 Developer"],
    [0, 17, 9, "9-to-5 Developer"],
    [7, 13, 0, "Early Bird"],
    [0, 13, 7, "Night Owl"],
    [7, 6, 7, "Night Owl"],
    [0, 0, 0, "9-to-5 Developer"],
  ] as const)(
    "uses unrounded shares for %i morning, %i afternoon and %i night commits",
    (morning, afternoon, night, expected) => {
      const dims = computePersonalityDimensions(
        makeMetrics({ timeBlocks: { morning, afternoon, evening: 0, night } })
      );
      expect(dims.workingStyle).toBe(expected);
    }
  );

  it("classifies as Night Owl when night commits >= 35%", () => {
    const metrics = makeMetrics({
      timeBlocks: { morning: 10, afternoon: 10, evening: 10, night: 50 },
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.workingStyle).toBe("Night Owl");
    expect(dims.nightCommitPct).toBe(63);
  });

  it("classifies as Early Bird when morning commits >= 35%", () => {
    const metrics = makeMetrics({
      timeBlocks: { morning: 50, afternoon: 10, evening: 10, night: 10 },
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.workingStyle).toBe("Early Bird");
    expect(dims.morningCommitPct).toBe(63);
  });

  it("classifies as Early Bird when morning and night are both >= 35% but morning is larger", () => {
    const metrics = makeMetrics({
      timeBlocks: { morning: 45, afternoon: 10, evening: 10, night: 35 },
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.workingStyle).toBe("Early Bird");
  });

  it("classifies as Night Owl when morning and night are both >= 35% but night is larger", () => {
    const metrics = makeMetrics({
      timeBlocks: { morning: 35, afternoon: 10, evening: 10, night: 45 },
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.workingStyle).toBe("Night Owl");
  });

  it("defaults to 9-to-5 Developer when no time block dominates", () => {
    const metrics = makeMetrics({
      timeBlocks: { morning: 10, afternoon: 20, evening: 20, night: 10 },
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.workingStyle).toBe("9-to-5 Developer");
  });

  it("classifies Sprinter when burstiness >= 1.1", () => {
    // Few high-count days = high variance = Sprinter
    // 2 days with 100 commits, 3 days with 0: mean=40, CV≈1.41 -> Sprinter
    const metrics = makeMetrics({
      commitsByDay: [
        { date: "2026-01-01", count: 100 },
        { date: "2026-01-02", count: 100 },
        { date: "2026-01-03", count: 0 },
        { date: "2026-01-04", count: 0 },
        { date: "2026-01-05", count: 0 },
      ],
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.commitPattern).toBe("Sprinter");
  });

  it("classifies Marathoner when burstiness < 1.1", () => {
    // Even counts = low variance = Marathoner
    const metrics = makeMetrics({
      commitsByDay: [
        { date: "2026-01-01", count: 5 },
        { date: "2026-01-02", count: 5 },
        { date: "2026-01-03", count: 5 },
      ],
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.commitPattern).toBe("Marathoner");
  });

  it("counts days missing from sparse commitsByDay as zero-commit days", () => {
    // The contributions API only returns days with commits. One commit on
    // each of 5 days spread over a 90-day window is bursty, not steady.
    const metrics = makeMetrics({
      commitsByDay: [
        { date: "2026-09-01", count: 1 },
        { date: "2026-09-20", count: 1 },
        { date: "2026-10-10", count: 1 },
        { date: "2026-11-01", count: 1 },
        { date: "2026-11-28", count: 1 },
      ],
      windowDays: 90,
    });
    const dims = computePersonalityDimensions(metrics);
    expect(dims.commitPattern).toBe("Sprinter");
  });

  it("gives the same result as passing the zero days explicitly", () => {
    const sparse = [
      { date: "2026-01-01", count: 3 },
      { date: "2026-01-05", count: 1 },
      { date: "2026-01-09", count: 2 },
    ];
    const dense = Array.from({ length: 10 }, (_, i) => {
      const date = `2026-01-${String(i + 1).padStart(2, "0")}`;
      return { date, count: sparse.find((d) => d.date === date)?.count ?? 0 };
    });
    const fromSparse = computePersonalityDimensions(
      makeMetrics({ commitsByDay: sparse, windowDays: 10 })
    );
    const fromDense = computePersonalityDimensions(
      makeMetrics({ commitsByDay: dense })
    );
    expect(fromSparse.commitPattern).toBe("Sprinter");
    expect(fromSparse.commitPattern).toBe(fromDense.commitPattern);
  });

  it("still classifies Marathoner when commits land on every day of the window", () => {
    const commitsByDay = Array.from({ length: 90 }, (_, i) => ({
      date: `day-${i}`,
      count: 3,
    }));
    const dims = computePersonalityDimensions(
      makeMetrics({ commitsByDay, windowDays: 90 })
    );
    expect(dims.commitPattern).toBe("Marathoner");
  });

  it("ignores a windowDays smaller than the number of entries", () => {
    const metrics = makeMetrics({
      commitsByDay: [
        { date: "2026-01-01", count: 5 },
        { date: "2026-01-02", count: 5 },
        { date: "2026-01-03", count: 5 },
      ],
      windowDays: 1,
    });
    expect(computePersonalityDimensions(metrics).commitPattern).toBe(
      "Marathoner"
    );
  });

  it("classifies as Open Source Hero when committing to 3+ repos owned by others", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ repoCount: 5, externalRepoCount: 3 })
    );
    expect(dims.collaborationStyle).toBe("Open Source Hero");
  });

  it("does not count the user's own repos as collaboration", () => {
    // 16 active repos, all their own, and 2 merged PRs: a solo developer.
    const dims = computePersonalityDimensions(
      makeMetrics({ repoCount: 16, externalRepoCount: 0, prsMerged: 2 })
    );
    expect(dims.collaborationStyle).toBe("Solo Coder");
  });

  it("treats a missing externalRepoCount as no external repos", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ repoCount: 16, prsMerged: 2 })
    );
    expect(dims.collaborationStyle).toBe("Solo Coder");
  });

  it("classifies as Team Player when committing to a repo owned by someone else", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ repoCount: 16, externalRepoCount: 1, prsMerged: 2 })
    );
    expect(dims.collaborationStyle).toBe("Team Player");
  });

  it("classifies as Open Source Hero with 15+ PRs merged into repos owned by others", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ prsMerged: 20, externalPrsMerged: 15 })
    );
    expect(dims.collaborationStyle).toBe("Open Source Hero");
  });

  it("classifies as Team Player with 4+ PRs merged into repos owned by others", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ prsMerged: 5, externalPrsMerged: 4, repoCount: 2 })
    );
    expect(dims.collaborationStyle).toBe("Team Player");
  });

  it("does not count PRs merged into the user's own repos as collaboration", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ prsMerged: 20, externalPrsMerged: 0, repoCount: 1 })
    );
    expect(dims.collaborationStyle).toBe("Solo Coder");
  });

  it("classifies as Solo Coder otherwise", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ prsMerged: 2, repoCount: 1 })
    );
    expect(dims.collaborationStyle).toBe("Solo Coder");
  });

  it("perfectionismScore is between 0 and 100", () => {
    const dims = computePersonalityDimensions(makeMetrics());
    expect(dims.perfectionismScore).toBeGreaterThanOrEqual(0);
    expect(dims.perfectionismScore).toBeLessThanOrEqual(100);
  });

  it("scores consistency by active-day rate, independent of commit volume", () => {
    const oneCommitPerActiveDay = computePersonalityDimensions(
      makeMetrics({ avgMergeTimeDays: 0, activeDays: 73, totalCommits: 73 })
    );
    const tenCommitsPerActiveDay = computePersonalityDimensions(
      makeMetrics({ avgMergeTimeDays: 0, activeDays: 73, totalCommits: 730 })
    );

    expect(oneCommitPerActiveDay.perfectionismScore).toBe(8);
    expect(tenCommitsPerActiveDay.perfectionismScore).toBe(8);
  });

  it("does not score review thoroughness from how long the user's own PRs wait to merge", async () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ avgMergeTimeDays: 3, activeDays: 73 })
    );

    // Only the consistency half: 73 / 365 * 40 = 8.
    expect(dims.perfectionismScore).toBe(8);
    expect(
      (
        await buildFallbackReport(dims, {
          longestStreak: 10,
          prsMerged: 3,
        })
      ).strengths
    ).not.toContain("Careful, thorough reviewer");
  });

  it("treats missing review counts as no reviews", () => {
    const dims = computePersonalityDimensions(makeMetrics({ activeDays: 0 }));
    expect(dims.perfectionismScore).toBe(0);
  });

  it("gives 40 points for reviewing 10 of other people's PRs with approvals only", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ activeDays: 0, prsReviewed: 10, changesRequested: 0 })
    );
    expect(dims.perfectionismScore).toBe(40);
  });

  it("adds up to 20 points for reviews that request changes", () => {
    const score = (changesRequested: number) =>
      computePersonalityDimensions(
        makeMetrics({ activeDays: 0, prsReviewed: 10, changesRequested })
      ).perfectionismScore;

    expect(score(5)).toBe(50);
    expect(score(10)).toBe(60);
    // More change requests than reviewed PRs (several rounds) still caps at 60.
    expect(score(25)).toBe(60);
  });

  it("scales review points by volume, so one review earns little", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ activeDays: 0, prsReviewed: 1, changesRequested: 1 })
    );
    expect(dims.perfectionismScore).toBe(6);
  });

  it("calls a regular, critical reviewer a careful, thorough reviewer", async () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ activeDays: 146, prsReviewed: 12, changesRequested: 6 })
    );

    // 40 * 1 + 20 * 0.5 = 50 for reviews, 146 / 365 * 40 = 16 for consistency.
    expect(dims.perfectionismScore).toBe(66);
    expect(
      (
        await buildFallbackReport(dims, {
          longestStreak: 10,
          prsMerged: 3,
        })
      ).strengths
    ).toContain("Careful, thorough reviewer");
  });

  it("clamps perfectionismScore to 100 even with large avgMergeTimeDays", () => {
    const dims = computePersonalityDimensions(
      makeMetrics({ avgMergeTimeDays: 100, activeDays: 100 })
    );
    expect(dims.perfectionismScore).toBeLessThanOrEqual(100);
  });
});

describe("buildFallbackReport", () => {
  it("keeps a one-commit morning lead when both displayed shares round to 40%", async () => {
    const metrics = makeMetrics({
      totalCommits: 200,
      activeDays: 4,
      longestStreak: 4,
      currentStreak: 4,
      // Ten pre-6am commits fall in the night block but count toward before9am.
      timeBlocks: { morning: 70, afternoon: 41, evening: 0, night: 89 },
      edgeHours: { before9am: 80, after9pm: 79 },
      commitsByDay: makeCommitsByDay([50, 50, 50, 50]),
    });
    const dims = computePersonalityDimensions(metrics);

    expect(dims.morningCommitPct).toBe(40);
    expect(dims.nightCommitPct).toBe(40);
    expect(dims.workingStyle).toBe("Early Bird");

    const report = await buildFallbackReport(dims, metrics);
    expect(report.archetype).toBe("The Sunrise Strategist");
  });

  it("includes archetype from ARCHETYPE_BY_STYLE lookup", async () => {
    const dims = computePersonalityDimensions(
      makeMetrics({
        timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 100 },
        // spread commits over 100 days so CV is low -> Marathoner
        commitsByDay: Array.from({ length: 100 }, (_, i) => ({
          date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
          count: i < 80 ? 1 : 0,
        })),
      })
    );
    const report = await buildFallbackReport(dims, {
      longestStreak: 7,
      prsMerged: 20,
    });
    expect(report.archetype).toBe("The Nocturnal Craftsman"); // Night Owl + Marathoner
    expect(report.source).toBe("fallback");
  });

  it("includes a tagline mentioning working style and commit pattern", async () => {
    const dims = computePersonalityDimensions(
      makeMetrics({
        timeBlocks: { morning: 100, afternoon: 0, evening: 0, night: 0 },
        commitsByDay: makeCommitsByDay([5, 5, 5]),
      })
    );
    const report = await buildFallbackReport(dims, {
      longestStreak: 3,
      prsMerged: 1,
    });
    expect(report.tagline).toContain("Early Bird");
    expect(report.tagline).toContain("marathoner");
  });

  it("includes at least three strengths", async () => {
    const dims = computePersonalityDimensions(makeMetrics({ prsMerged: 20 }));
    const report = await buildFallbackReport(dims, {
      longestStreak: 5,
      prsMerged: 20,
    });
    expect(report.strengths.length).toBeGreaterThanOrEqual(3);
  });

  it("does not name a repository in the description when there is none", async () => {
    const dims = computePersonalityDimensions(makeMetrics());
    const report = await buildFallbackReport(dims, {
      longestStreak: 4,
      prsMerged: 0,
    });
    expect(report.description).toContain("shows real follow-through.");
    expect(report.description).not.toMatch(/follow-through on/);
  });

  it("does not attribute the longest streak to the top repository", async () => {
    const metrics = makeMetrics({
      topRepoName: "new-repo",
      longestStreak: 7,
      prsMerged: 2,
    });
    const dims = computePersonalityDimensions(metrics);
    const report = await buildFallbackReport(dims, metrics);
    expect(report.description).toContain("longest streak of 7 days");
    expect(report.description).not.toContain("new-repo");
  });

  it("funFact mentions the merged PR count", async () => {
    const dims = computePersonalityDimensions(makeMetrics({ prsMerged: 12 }));
    const report = await buildFallbackReport(dims, {
      longestStreak: 5,
      prsMerged: 12,
    });
    expect(report.funFact).toContain("12");
  });

  it("uses the singular 'day' for a 1-day longest streak", async () => {
    const dims = computePersonalityDimensions(makeMetrics());
    const report = await buildFallbackReport(dims, {
      longestStreak: 1,
      prsMerged: 3,
    });
    expect(report.description).toContain("longest streak of 1 day shows");
    expect(report.description).not.toContain("1 days");
  });

  it("leaves out the streak clause when the longest streak is 0", async () => {
    const dims = computePersonalityDimensions(makeMetrics());
    const report = await buildFallbackReport(dims, {
      longestStreak: 0,
      prsMerged: 3,
    });
    expect(report.description).not.toContain("0 days");
    expect(report.description).not.toContain("follow-through");
    expect(report.description.endsWith(".")).toBe(true);
  });

  it("uses the singular 'merged PR' when one PR is merged", async () => {
    const dims = computePersonalityDimensions(makeMetrics({ prsMerged: 1 }));
    const report = await buildFallbackReport(dims, {
      longestStreak: 5,
      prsMerged: 1,
    });
    expect(report.funFact).toContain("1 merged PR and counting");
  });

  it("scopes a zero merge count to this period", async () => {
    const dims = computePersonalityDimensions(makeMetrics({ prsMerged: 0 }));
    const report = await buildFallbackReport(dims, {
      longestStreak: 5,
      prsMerged: 0,
    });
    expect(report.funFact).toBe(
      "No PRs were merged in this period — your commit history already tells a clearer story than your resume."
    );
    expect(report.funFact).not.toContain("0 merged PRs");
    expect(report.funFact).not.toContain("and counting");
    expect(report.funFact).not.toMatch(/first merged PR/i);
  });
});

describe("buildFallbackReport language", () => {
  const metrics = { longestStreak: 2, prsMerged: 1 };
  const dims = () => computePersonalityDimensions(makeMetrics());

  it("keeps the English report when no locale is given", async () => {
    const report = await buildFallbackReport(dims(), metrics);
    expect(report).toEqual(await buildFallbackReport(dims(), metrics, "en"));
    expect(report.description).toContain(
      "your longest streak of 2 days shows real follow-through"
    );
  });

  it.each(["hi", "es", "pt-BR"] as const)(
    "writes the %s fallback prose in that language",
    async (locale) => {
      const english = await buildFallbackReport(dims(), metrics, "en");
      const report = await buildFallbackReport(dims(), metrics, locale);

      // Every piece of prose differs from the English template.
      expect(report.archetype).not.toBe(english.archetype);
      expect(report.tagline).not.toBe(english.tagline);
      expect(report.description).not.toBe(english.description);
      expect(report.funFact).not.toBe(english.funFact);
      report.strengths.forEach((strength, i) => {
        expect(strength).not.toBe(english.strengths[i]);
      });
      if (locale === "hi") {
        expect(report.description).toMatch(/[\u0900-\u097F]/);
      }
      expect(report.description).toContain("2");
      expect(report.funFact).toContain("1");
      expect(report.description).not.toContain("follow-through");
    }
  );

  it("keeps scores and enum identifiers unchanged in other languages", async () => {
    const english = await buildFallbackReport(dims(), metrics, "en");
    const hindi = await buildFallbackReport(dims(), metrics, "hi");

    expect(hindi.workingStyle).toBe(english.workingStyle);
    expect(hindi.commitPattern).toBe(english.commitPattern);
    expect(hindi.collaborationStyle).toBe(english.collaborationStyle);
    expect(hindi.perfectionismScore).toBe(english.perfectionismScore);
    expect(hindi.nightCommitPct).toBe(english.nightCommitPct);
    expect(hindi.morningCommitPct).toBe(english.morningCommitPct);
    expect(hindi.source).toBe("fallback");
  });

  it("uses singular day and PR wording in translated fallbacks", async () => {
    const report = await buildFallbackReport(
      dims(),
      { longestStreak: 1, prsMerged: 1 },
      "es"
    );
    expect(report.description).toContain("1 día ");
    expect(report.funFact).toMatch(/^1 PR fusionado /);
  });

  it("leaves out the streak clause in every language when the streak is 0", async () => {
    for (const locale of ["en", "es", "hi", "pt-BR"] as const) {
      const report = await buildFallbackReport(
        dims(),
        { longestStreak: 0, prsMerged: 0 },
        locale
      );
      expect(report.description).not.toContain("0");
      expect(report.description).not.toMatch(/\{\w+\}/);
    }
  });

  it("lowercases the working style in Spanish and Portuguese taglines", async () => {
    const es = await buildFallbackReport(dims(), metrics, "es");
    const pt = await buildFallbackReport(dims(), metrics, "pt-BR");
    const en = await buildFallbackReport(dims(), metrics, "en");
    const hi = await buildFallbackReport(dims(), metrics, "hi");

    expect(es.tagline).toContain("desarrollador de 9 a 5");
    expect(es.tagline).not.toMatch(/Desarrollador/);
    expect(pt.tagline).toContain("desenvolvedor das 9 às 17");
    expect(pt.tagline).not.toMatch(/Desenvolvedor/);
    expect(en.tagline.startsWith("9-to-5 Developer")).toBe(true);
    expect(hi.tagline.startsWith("9-से-5 डेवलपर")).toBe(true);
  });

  it("says no PRs were merged in this period in every language", async () => {
    const none = { longestStreak: 5, prsMerged: 0 };
    const expected = {
      en: "No PRs were merged in this period — your commit history already tells a clearer story than your resume.",
      es: "No se fusionó ningún PR en este período: tu historial de commits ya cuenta una historia más clara que tu currículum.",
      hi: "इस अवधि में कोई PR मर्ज नहीं हुआ — आपका कमिट इतिहास पहले से ही आपके रिज़्यूमे से कहीं साफ़ कहानी बताता है।",
      "pt-BR":
        "Nenhum PR foi mesclado neste período — seu histórico de commits já conta uma história mais clara do que seu currículo.",
    } as const;

    for (const locale of ["en", "es", "hi", "pt-BR"] as const) {
      const report = await buildFallbackReport(dims(), none, locale);
      expect(report.funFact).toBe(expected[locale]);
    }
  });
});

describe("hasEnoughActivityForPersonality", () => {
  it("is false with no commits in the window", () => {
    expect(hasEnoughActivityForPersonality({ commitsByDay: [] })).toBe(false);
  });

  it("is false for a single commit", () => {
    expect(
      hasEnoughActivityForPersonality({ commitsByDay: makeCommitsByDay([1]) })
    ).toBe(false);
  });

  it("is false when every commit falls on too few days", () => {
    // 40 commits, but only on 2 days: enough volume, no rhythm to read.
    expect(
      hasEnoughActivityForPersonality({
        commitsByDay: makeCommitsByDay([20, 20]),
      })
    ).toBe(false);
  });

  it("is false one commit short of the minimum", () => {
    expect(
      hasEnoughActivityForPersonality({
        commitsByDay: makeCommitsByDay([3, 3, MIN_PERSONALITY_COMMITS - 7]),
      })
    ).toBe(false);
  });

  it("is true at exactly the minimum commits and active days", () => {
    const counts = Array(MIN_PERSONALITY_ACTIVE_DAYS).fill(1);
    counts[0] += MIN_PERSONALITY_COMMITS - MIN_PERSONALITY_ACTIVE_DAYS;
    expect(
      hasEnoughActivityForPersonality({
        commitsByDay: makeCommitsByDay(counts),
      })
    ).toBe(true);
  });

  it("ignores zero-count days when counting active days", () => {
    expect(
      hasEnoughActivityForPersonality({
        commitsByDay: makeCommitsByDay([5, 0, 0, 5]),
      })
    ).toBe(false);
  });

  // The defaults this guards against: no commits reads as a steady 9-to-5 builder.
  it("guards the input that would otherwise become The Steady Builder", async () => {
    const metrics = makeMetrics({
      totalCommits: 0,
      activeDays: 0,
      longestStreak: 0,
      currentStreak: 0,
      prsMerged: 0,
      commitsByDay: [],
      windowDays: 90,
    });
    const dims = computePersonalityDimensions(metrics);
    expect((await buildFallbackReport(dims, metrics)).archetype).toBe(
      "The Steady Builder"
    );
    expect(hasEnoughActivityForPersonality(metrics)).toBe(false);
  });
});
