import { describe, expect, it } from "vitest";
import {
  isActivityDerivedGoalUnit,
  normalizeGoalUnit,
} from "@/lib/goal-units";

describe("goal unit normalization", () => {
  it.each(["Commits", " COMMITS ", "PrS", " reviews "])(
    "recognizes activity-derived unit aliases: %s",
    (unit) => {
      expect(isActivityDerivedGoalUnit(unit)).toBe(true);
    }
  );

  it("canonicalizes known activity-derived units but preserves custom labels", () => {
    expect(normalizeGoalUnit(" Commits ")).toBe("commits");
    expect(normalizeGoalUnit(" PRS ")).toBe("prs");
    expect(normalizeGoalUnit(" Side Projects ")).toBe("Side Projects");
  });

  it("does not classify custom unit labels as activity-derived", () => {
    expect(isActivityDerivedGoalUnit("Hours")).toBe(false);
  });
});
