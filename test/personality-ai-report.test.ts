import { describe, expect, it } from "vitest";
import { parsePersonalityAiReport } from "@/lib/personality-ai-report";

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

  it("accepts a report that follows a bracketed citation", () => {
    const raw =
      "Based on your data [1], here is the report: " + JSON.stringify(valid);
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

  it("deduplicates strengths case-insensitively before applying the cap", () => {
    const parsed = parsePersonalityAiReport(
      JSON.stringify({
        ...valid,
        strengths: [
          "Deep focus",
          " deep   focus ",
          "DEEP FOCUS",
          "Fast reviews",
          "Steady streaks",
          "Calm debugging",
        ],
      })
    );
    expect(parsed?.strengths).toEqual([
      "Deep focus",
      "Fast reviews",
      "Steady streaks",
      "Calm debugging",
    ]);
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
});
