/**
 * discord-sync only messages users for whom it is 20:00, so it has to be called
 * every hour or everyone outside UTC+0 is skipped.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  ".github/workflows/hourly-jobs.yml",
  "utf8"
).replace(/\r\n/g, "\n");

describe("Discord reminder schedule", () => {
  it("calls discord-sync every hour", () => {
    const job = workflow.match(
      /- path: \/api\/notifications\/discord-sync\n\s+schedules: "([^"]+)"/
    );
    expect(job?.[1].split("|")).toContain("0 * * * *");
    expect(workflow).toContain('- cron: "0 * * * *"');
  });
});
