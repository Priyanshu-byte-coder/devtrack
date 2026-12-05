import { describe, expect, it } from "vitest";
import { previousQuestWeek, questWeek } from "@/lib/quests/week";

describe("questWeek", () => {
  it("runs Monday to Sunday in UTC", () => {
    const week = questWeek(new Date("2026-12-05T15:00:00Z"));
    expect(week.key).toBe("2026-W49");
    expect(week.number).toBe(49);
    expect(week.start.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(week.deadline).toBe("2026-12-06");
  });

  it("keeps Sunday night and Monday morning in different weeks", () => {
    expect(questWeek(new Date("2026-12-06T23:59:59Z")).key).toBe("2026-W49");
    expect(questWeek(new Date("2026-12-07T00:00:00Z")).key).toBe("2026-W50");
  });

  it("uses ISO week years at the turn of the year", () => {
    expect(questWeek(new Date("2021-01-01T12:00:00Z")).key).toBe("2020-W53");
    expect(questWeek(new Date("2024-12-30T12:00:00Z")).key).toBe("2025-W01");
    expect(questWeek(new Date("2027-01-01T12:00:00Z")).key).toBe("2026-W53");
  });

  it("steps back to last week", () => {
    expect(
      previousQuestWeek(questWeek(new Date("2026-12-05T00:00:00Z"))).key
    ).toBe("2026-W48");
    expect(
      previousQuestWeek(questWeek(new Date("2025-01-01T00:00:00Z"))).key
    ).toBe("2024-W52");
  });
});
