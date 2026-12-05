import { describe, expect, it } from "vitest";
import {
  parsePersonalityAiReport,
  validatePersonalityAiReport,
  type PersonalityAiProse,
  type PersonalityValidationContext,
} from "@/lib/personality-ai-report";

describe("parsePersonalityAiReport", () => {
  const valid = {
    archetype: "The Midnight Architect",
    tagline: "Ships while the world sleeps.",
    description: "You do your best work after dark.",
    strengths: ["Deep focus", "Fast reviews", "Steady streaks"],
    funFact: "Your busiest hour is 1am.",
  };

  it("accepts a reply wrapped in a preamble and fences", () => {
    const raw =
      "Here is the report:\n```json\n" + JSON.stringify(valid) + "\n```";
    expect(parsePersonalityAiReport(raw)).toEqual(valid);
  });

  it("trims whitespace from every field", () => {
    const parsed = parsePersonalityAiReport(
      JSON.stringify({
        ...valid,
        archetype: "  The Owl \n",
        strengths: [" a "],
      })
    );
    expect(parsed?.archetype).toBe("The Owl");
    expect(parsed?.strengths).toEqual(["a"]);
  });

  it("deduplicates strengths case-insensitively", () => {
    const parsed = parsePersonalityAiReport(
      JSON.stringify({
        ...valid,
        strengths: ["Deep focus", "deep focus", "Fast reviews"],
      })
    );
    expect(parsed?.strengths).toEqual(["Deep focus", "Fast reviews"]);
  });

  it.each(["archetype", "tagline", "description", "funFact"] as const)(
    "rejects a reply whose %s is missing or blank",
    (field) => {
      expect(
        parsePersonalityAiReport(
          JSON.stringify({ ...valid, [field]: undefined })
        )
      ).toBeNull();
      expect(
        parsePersonalityAiReport(JSON.stringify({ ...valid, [field]: "   " }))
      ).toBeNull();
      expect(
        parsePersonalityAiReport(JSON.stringify({ ...valid, [field]: 42 }))
      ).toBeNull();
    }
  );

  it("drops non-string and blank strengths and keeps at most four", () => {
    const parsed = parsePersonalityAiReport(
      JSON.stringify({
        ...valid,
        strengths: ["a", 7, "", null, "b", "c", "d", "e"],
      })
    );
    expect(parsed?.strengths).toEqual(["a", "b", "c", "d"]);
  });

  it("rejects a reply with no usable strengths", () => {
    expect(
      parsePersonalityAiReport(JSON.stringify({ ...valid, strengths: [] }))
    ).toBeNull();
    expect(
      parsePersonalityAiReport(JSON.stringify({ ...valid, strengths: ["", 3] }))
    ).toBeNull();
    expect(
      parsePersonalityAiReport(
        JSON.stringify({ ...valid, strengths: "Deep focus" })
      )
    ).toBeNull();
  });

  it("returns null for prose with no JSON", () => {
    expect(parsePersonalityAiReport("Sorry, I cannot do that.")).toBeNull();
  });

  it("rejects oversized archetypes, multi-line archetypes, and template placeholders", () => {
    expect(
      parsePersonalityAiReport(
        JSON.stringify({ ...valid, archetype: "A".repeat(81) })
      )
    ).toBeNull();
    expect(
      parsePersonalityAiReport(
        JSON.stringify({ ...valid, archetype: "Line one\nLine two" })
      )
    ).toBeNull();
    expect(
      parsePersonalityAiReport(
        JSON.stringify({ ...valid, funFact: "You ship fast on [repo]." })
      )
    ).toBeNull();
    expect(
      parsePersonalityAiReport(
        JSON.stringify({
          ...valid,
          archetype: "a punchy 2-4 word developer archetype name",
        })
      )
    ).toBeNull();
  });
});

describe("validatePersonalityAiReport — grounding and contradiction checks", () => {
  const earlyBirdContext: PersonalityValidationContext = {
    dimensions: {
      workingStyle: "Early Bird",
      commitPattern: "Marathoner",
      collaborationStyle: "Team Player",
      perfectionismScore: 72,
      nightCommitPct: 6,
      morningCommitPct: 64,
    },
    metrics: {
      totalCommits: 1250,
      activeDays: 45,
      longestStreak: 14,
      prsMerged: 8,
      medianMergeTimeDays: 0.5,
      repoCount: 6,
      topRepoName: "devtrack-2026",
    },
  };

  const groundedEarlyBird: PersonalityAiProse = {
    archetype: "The Dawn Strategist",
    tagline: "Steady morning momentum across 6 repositories.",
    description:
      "You ship 64% of your commits before 9am with a 1,250-commit pace over 45 active days in devtrack-2026, keeping a 14-day longest streak.",
    strengths: ["Morning focus", "Steady cadence", "12 hours PR turnaround"],
    funFact: "With 8 merged PRs, you average 0.5 days from open to merge.",
  };

  it("accepts grounded prose with comma-formatted numbers, repo digits, and hour conversions", () => {
    expect(
      validatePersonalityAiReport(groundedEarlyBird, earlyBirdContext)
    ).toEqual({ valid: true, reasons: [] });
    expect(
      parsePersonalityAiReport(
        JSON.stringify(groundedEarlyBird),
        earlyBirdContext
      )
    ).toEqual(groundedEarlyBird);
  });

  it("accepts percentages rounded within 1 percentage point", () => {
    const rounded: PersonalityAiProse = {
      ...groundedEarlyBird,
      description: "Roughly 65% of your commits land before 9am.",
    };
    expect(validatePersonalityAiReport(rounded, earlyBirdContext).valid).toBe(
      true
    );
  });

  it("allows negated contrasts without false-positive contradiction failures", () => {
    const contrasted: PersonalityAiProse = {
      ...groundedEarlyBird,
      description:
        "You are definitely not a night owl — 64% of your commits happen before 9am.",
    };
    expect(
      validatePersonalityAiReport(contrasted, earlyBirdContext).valid
    ).toBe(true);
  });

  it("rejects workingStyle contradictions for Early Bird, Night Owl, and 9-to-5 Developer", () => {
    const earlyBirdAsNightOwl: PersonalityAiProse = {
      ...groundedEarlyBird,
      archetype: "The Midnight Owl",
      description: "You do your best coding late-night after midnight.",
    };
    expect(
      validatePersonalityAiReport(earlyBirdAsNightOwl, earlyBirdContext)
    ).toEqual({
      valid: false,
      reasons: ["contradicts_working_style:Early Bird"],
    });

    const earlyBirdAt1Am: PersonalityAiProse = {
      ...groundedEarlyBird,
      funFact: "Your peak commit hour is 1am.",
    };
    expect(
      parsePersonalityAiReport(JSON.stringify(earlyBirdAt1Am), earlyBirdContext)
    ).toBeNull();

    const nightOwlContext: PersonalityValidationContext = {
      ...earlyBirdContext,
      dimensions: {
        ...earlyBirdContext.dimensions,
        workingStyle: "Night Owl",
        nightCommitPct: 68,
        morningCommitPct: 4,
      },
    };
    expect(
      validatePersonalityAiReport(
        {
          ...groundedEarlyBird,
          archetype: "The Sunrise Builder",
          description: "You thrive at sunrise.",
        },
        nightOwlContext
      ).reasons
    ).toContain("contradicts_working_style:Night Owl");

    const nineToFiveContext: PersonalityValidationContext = {
      ...earlyBirdContext,
      dimensions: {
        ...earlyBirdContext.dimensions,
        workingStyle: "9-to-5 Developer",
      },
    };
    expect(
      validatePersonalityAiReport(
        { ...groundedEarlyBird, archetype: "The Night Owl" },
        nineToFiveContext
      ).reasons
    ).toContain("contradicts_working_style:9-to-5 Developer");
  });

  it("rejects commitPattern and collaborationStyle contradictions", () => {
    expect(
      validatePersonalityAiReport(
        {
          ...groundedEarlyBird,
          description: "You are a classic sprinter in short bursts.",
        },
        earlyBirdContext
      ).reasons
    ).toContain("contradicts_commit_pattern:Marathoner");

    expect(
      validatePersonalityAiReport(
        {
          ...groundedEarlyBird,
          description: "You are a pure solo coder.",
        },
        earlyBirdContext
      ).reasons
    ).toContain("contradicts_collaboration_style:Team Player");
  });

  it("rejects fabricated percentages and unsupported metric numbers", () => {
    const badPct: PersonalityAiProse = {
      ...groundedEarlyBird,
      description: "You write 88% of your commits before 9am.",
    };
    expect(validatePersonalityAiReport(badPct, earlyBirdContext)).toEqual({
      valid: false,
      reasons: ["unsupported_number:88%"],
    });

    const badStreak: PersonalityAiProse = {
      ...groundedEarlyBird,
      funFact: "You maintained a 42-day streak across 6 repos.",
    };
    expect(validatePersonalityAiReport(badStreak, earlyBirdContext)).toEqual({
      valid: false,
      reasons: ["unsupported_number:42"],
    });
  });

  it("rejects merged PR or streak claims when the actual metric is zero", () => {
    const zeroPrContext: PersonalityValidationContext = {
      ...earlyBirdContext,
      metrics: {
        ...earlyBirdContext.metrics,
        totalCommits: 5,
        activeDays: 5,
        longestStreak: 0,
        prsMerged: 0,
        medianMergeTimeDays: null,
      },
    };

    const fakePrs: PersonalityAiProse = {
      archetype: "The Dawn Strategist",
      tagline: "Steady morning momentum.",
      description: "You shipped 5 merged PRs before 9am.",
      strengths: ["Morning focus"],
      funFact: "Consistent morning coder.",
    };
    expect(
      validatePersonalityAiReport(fakePrs, zeroPrContext).reasons
    ).toContain("claims_merged_prs_when_zero");

    const fakeStreak: PersonalityAiProse = {
      archetype: "The Dawn Strategist",
      tagline: "Steady morning momentum.",
      description: "You kept a 5-day streak going.",
      strengths: ["Morning focus"],
      funFact: "Consistent morning coder.",
    };
    expect(
      validatePersonalityAiReport(fakeStreak, zeroPrContext).reasons
    ).toContain("claims_streak_when_zero");
  });
});
