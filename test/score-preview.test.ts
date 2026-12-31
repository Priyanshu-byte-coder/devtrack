import { describe, expectTypeOf, it } from "vitest";
import type { ScorePreview } from "@/lib/score-preview";

// ScorePreview is a type-only contract. The project's tsc --noEmit check
// enforces these assertions; API response behavior is tested separately.
describe("ScorePreview contract", () => {
  it("requires identifying and ranking fields with consistent scalar types", () => {
    expectTypeOf<ScorePreview["login"]>().toEqualTypeOf<string>();
    expectTypeOf<ScorePreview["member"]>().toEqualTypeOf<boolean>();
    expectTypeOf<ScorePreview["level"]>().toEqualTypeOf<number>();
    expectTypeOf<ScorePreview["rankEstimated"]>().toEqualTypeOf<boolean>();
    expectTypeOf<ScorePreview["players"]>().toEqualTypeOf<number>();
  });

  it("represents unavailable display or statistic data with null, not undefined", () => {
    for (const value of ["name", "tier", "topLanguage"] as const) {
      expectTypeOf<ScorePreview[typeof value]>().toEqualTypeOf<string | null>();
    }
    for (const value of ["rank", "streak", "contributions", "prs"] as const) {
      expectTypeOf<ScorePreview[typeof value]>().toEqualTypeOf<number | null>();
    }
  });
});
