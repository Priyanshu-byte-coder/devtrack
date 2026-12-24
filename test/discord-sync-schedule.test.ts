/**
 * discord-sync messages users in their evening (20:00-23:59 local), so it has
 * to be called every hour or users in most timezones are skipped.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  ".github/workflows/hourly-jobs.yml",
  "utf8"
).replace(/\r\n/g, "\n");

const crons = [...workflow.matchAll(/- cron: "([^"]+)"/g)].map((m) => m[1]);

describe("Scheduled jobs", () => {
  it("calls discord-sync every hour", () => {
    const job = workflow.match(
      /- path: \/api\/notifications\/discord-sync\n\s+schedules: "([^"]+)"/
    );
    const hourly = job?.[1].split("|").find((s) => / \* \* \* \*$/.test(s));
    expect(hourly).toMatch(/^\d+ \* \* \* \*$/);
    expect(crons).toContain(hourly);
  });

  it("keeps every schedule off the busy first minutes of the hour", () => {
    // GitHub drops many scheduled runs queued for :00-:09.
    for (const cron of crons) {
      expect(Number(cron.split(" ")[0]), cron).toBeGreaterThanOrEqual(10);
    }
  });

  it("only lists schedules a job actually uses, and vice versa", () => {
    const used = [...workflow.matchAll(/schedules: "([^"]+)"/g)].flatMap((m) =>
      m[1].split("|")
    );
    expect(new Set(used)).toEqual(new Set(crons));
  });
});
