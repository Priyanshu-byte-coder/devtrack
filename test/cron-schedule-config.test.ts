// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";

interface MatrixJob {
  path: string;
  schedules: string;
  max_calls: number;
  emails: boolean;
}

interface HourlyJobsWorkflow {
  on: {
    schedule: Array<{ cron: string }>;
  };
  concurrency: {
    group: string;
    "cancel-in-progress": boolean;
  };
  jobs: {
    trigger: {
      strategy: {
        matrix: {
          include: MatrixJob[];
        };
      };
    };
  };
}

describe("hourly-jobs.yml scheduled cron configuration", () => {
  const workflowPath = path.join(
    process.cwd(),
    ".github/workflows/hourly-jobs.yml"
  );
  const workflow = yaml.load(
    readFileSync(workflowPath, "utf8")
  ) as HourlyJobsWorkflow;

  it("preserves non-canceling concurrency group to avoid overlapping runs", () => {
    expect(workflow.concurrency).toEqual({
      group: "hourly-jobs",
      "cancel-in-progress": false,
    });
  });

  it("has no duplicate job paths in the workflow matrix", () => {
    const entries = workflow.jobs.trigger.strategy.matrix.include;
    const paths = entries.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("schedules /api/cron/github-sync every 6 hours using existing cron triggers", () => {
    const entries = workflow.jobs.trigger.strategy.matrix.include;
    const githubSync = entries.find(
      (entry) => entry.path === "/api/cron/github-sync"
    );

    expect(githubSync).toBeDefined();
    expect(githubSync?.emails).toBe(false);
    expect(githubSync?.max_calls).toBeGreaterThanOrEqual(1);

    const declaredCrons = new Set(
      workflow.on.schedule.map((item) => item.cron)
    );
    const jobCrons = (githubSync?.schedules ?? "").split("|").filter(Boolean);
    expect(jobCrons).toEqual(["5 0 * * *", "5 6,12,18 * * *"]);
    for (const cron of jobCrons) {
      expect(declaredCrons.has(cron)).toBe(true);
    }
  });

  it("wires /api/cron/github-sync to a route that enforces auth, batch leasing, and time budget", () => {
    const routeSource = readFileSync(
      path.join(process.cwd(), "src/app/api/cron/github-sync/route.ts"),
      "utf8"
    );
    expect(routeSource).toContain("validateCronRequest");
    expect(routeSource).toContain('claimCronBatch("github-sync")');
    expect(routeSource).toContain("CRON_TIME_BUDGET_MS");
    expect(routeSource).toContain("hasMore:");
  });
});
