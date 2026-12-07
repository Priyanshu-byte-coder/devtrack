import { describe, expect, it } from "vitest";
import { countWeeklyIssueActivity } from "@/lib/weekly-summary-issues";

describe("countWeeklyIssueActivity", () => {
  const currentWeekStart = new Date("2026-06-15T00:00:00.000Z");
  const previousWeekStart = new Date("2026-06-08T00:00:00.000Z");
  const previousWeekEnd = new Date("2026-06-14T23:59:59.999Z");

  it("counts an older issue in the week it was closed, not its creation week", () => {
    const counts = countWeeklyIssueActivity(
      [],
      [
        {
          created_at: "2026-05-01T12:00:00.000Z",
          closed_at: "2026-06-16T12:00:00.000Z",
          state: "closed",
          state_reason: "completed",
        },
      ],
      currentWeekStart,
      previousWeekStart,
      previousWeekEnd
    );

    expect(counts).toEqual({
      thisWeek: { opened: 0, closed: 1 },
      lastWeek: { opened: 0, closed: 0 },
    });
  });

  it("counts opened and closed events in their own weeks", () => {
    const counts = countWeeklyIssueActivity(
      [
        {
          created_at: "2026-06-09T12:00:00.000Z",
          state: "closed",
          state_reason: "completed",
        },
        {
          created_at: "2026-06-15T01:00:00.000Z",
          state: "open",
        },
      ],
      [
        {
          created_at: "2026-06-09T12:00:00.000Z",
          closed_at: "2026-06-16T12:00:00.000Z",
          state: "closed",
          state_reason: "completed",
        },
      ],
      currentWeekStart,
      previousWeekStart,
      previousWeekEnd
    );

    expect(counts).toEqual({
      thisWeek: { opened: 1, closed: 1 },
      lastWeek: { opened: 1, closed: 0 },
    });
  });

  it("does not count issues closed as not planned or with invalid dates", () => {
    const counts = countWeeklyIssueActivity(
      [],
      [
        {
          created_at: "2026-06-10T12:00:00.000Z",
          closed_at: "2026-06-16T12:00:00.000Z",
          state: "closed",
          state_reason: "not_planned",
        },
        {
          created_at: "2026-06-10T12:00:00.000Z",
          closed_at: "not-a-date",
          state: "closed",
          state_reason: "completed",
        },
      ],
      currentWeekStart,
      previousWeekStart,
      previousWeekEnd
    );

    expect(counts.thisWeek.closed).toBe(0);
    expect(counts.lastWeek.closed).toBe(0);
  });
});
