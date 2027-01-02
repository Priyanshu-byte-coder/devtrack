import { describe, expect, it } from "vitest";
import { JOBS, jobStates, needsAttention } from "@/lib/admin/jobs";
import type { JobRow } from "@/lib/admin/types";

const now = Date.parse("2027-01-10T12:00:00Z");
const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();

function state(
  name: (typeof JOBS)[number]["name"],
  lastActivity: number,
  more: Partial<JobRow> = {}
) {
  const row: JobRow = {
    name,
    updated_at: ago(lastActivity),
    succeeded_at: ago(lastActivity),
    saved_on: null,
    running: false,
    unfinished: false,
    stopped: false,
    ...more,
  };
  return jobStates([row], now).find((job) => job.name === name)!.state;
}

describe("job states", () => {
  it("call a job that did its work on time", () => {
    expect(state("goals-sync", 6)).toBe("ok");
    expect(state("gamification", 11, { saved_on: "2027-01-10" })).toBe("ok");
    expect(needsAttention("ok")).toBe(false);
  });

  it("call a job that stopped running late", () => {
    expect(state("goals-sync", 11)).toBe("late");
    expect(state("weekly-webhooks", 31)).toBe("late");
    expect(needsAttention("late")).toBe(true);
  });

  it("call a job that keeps running without getting done late", () => {
    const stuck = { unfinished: true };
    expect(state("goals-sync", 1, { ...stuck, succeeded_at: ago(27) })).toBe(
      "late"
    );
    expect(
      state("leaderboard-refresh", 1, { ...stuck, succeeded_at: ago(27) })
    ).toBe("late");
    expect(state("open-source", 1, { ...stuck, succeeded_at: ago(241) })).toBe(
      "late"
    );
  });

  it("leave a job alone that carries on at its next run", () => {
    const more = { unfinished: true };
    expect(state("goals-sync", 1, { ...more, succeeded_at: ago(13) })).toBe(
      "unfinished"
    );
    expect(state("open-source", 11, { ...more, succeeded_at: ago(100) })).toBe(
      "unfinished"
    );
    expect(needsAttention("unfinished")).toBe(false);
  });

  it("report a run that crashed, however recent", () => {
    expect(state("gamification", 1, { stopped: true })).toBe("failed");
    expect(needsAttention("failed")).toBe(true);
    // Until a new run has started.
    expect(state("gamification", 0, { running: true })).toBe("running");
  });

  it("judge the daily ranks by the ranks that were saved", () => {
    // Ended normally an hour ago, but nothing was saved since the 8th.
    expect(state("gamification", 1, { saved_on: "2027-01-08" })).toBe("late");
    expect(
      state("gamification", 1, { saved_on: "2027-01-09", unfinished: true })
    ).toBe("late");
  });

  it("go by the last activity until a success is recorded", () => {
    expect(state("weekly-webhooks", 20, { succeeded_at: null })).toBe("ok");
    expect(state("weekly-webhooks", 31, { succeeded_at: null })).toBe("late");
  });

  it("report a job that never ran", () => {
    const states = jobStates([], now);
    expect(states.map((job) => job.name)).toContain("weekly-webhooks");
    expect(states.every((job) => job.state === "never")).toBe(true);
    expect(needsAttention("never")).toBe(true);
  });
});
