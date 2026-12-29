import { describe, expect, it } from "vitest";
import { plan, ROOM } from "@/components/city/draw";

describe("the city's plan", () => {
  it.each([1, 5, 50, 300, ROOM, ROOM + 200])(
    "gives each of %i buildings one lot",
    (count) => {
      const homes = plan(count)
        .lots.map((lot) => lot.index)
        .filter((index) => index >= 0)
        .sort((a, b) => a - b);
      expect(homes).toEqual(
        Array.from({ length: Math.min(count, ROOM) }, (_, i) => i)
      );
    }
  );

  it("puts the best nearest the middle", () => {
    const { lots } = plan(ROOM);
    const far = (index: number) => lots.find((l) => l.index === index)!.far;
    expect(far(0)).toBeLessThan(3);
    expect(far(ROOM - 1)).toBeGreaterThan(12);
  });
});
