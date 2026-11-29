import { describe, expect, it } from "vitest";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";

describe("resolveStreakTimeZone", () => {
  it("prefers a saved non-UTC timezone over the browser timezone", () => {
    expect(resolveStreakTimeZone("Asia/Kolkata", "America/Los_Angeles")).toBe(
      "Asia/Kolkata"
    );
  });

  it("uses the browser timezone when the saved preference is the default UTC", () => {
    expect(resolveStreakTimeZone("UTC", "Asia/Kolkata")).toBe("Asia/Kolkata");
  });

  it("uses the browser timezone when no saved preference exists", () => {
    expect(resolveStreakTimeZone(null, "Europe/London")).toBe("Europe/London");
  });

  it("falls back to the browser timezone for an invalid legacy saved value", () => {
    expect(resolveStreakTimeZone("Not/A_Timezone", "Asia/Kolkata")).toBe(
      "Asia/Kolkata"
    );
  });

  it("rejects an invalid browser timezone when it is needed as the fallback", () => {
    expect(() => resolveStreakTimeZone("UTC", "Not/A_Timezone")).toThrow(
      "Invalid browser timezone"
    );
  });
});
