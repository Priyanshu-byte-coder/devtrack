/**
 * Runs the script inside auto-unassign.yml against a fake GitHub client: one
 * reminder on day 5, unassigned on day 7, and a reply restarts the 7 days.
 */

import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const workflow = yaml.load(
  readFileSync(".github/workflows/auto-unassign.yml", "utf8")
) as {
  on: { schedule: { cron: string }[] };
  jobs: { unassign: { steps: { with: { script: string } }[] } };
};
const { script } = workflow.jobs.unassign.steps[0].with;

const NOW = new Date("2026-12-25T02:17:00Z").getTime();
const MARKER = "<!-- unassign-reminder -->";
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

const comment = (login: string, days: number, body = "Still on it") => ({
  event: "commented",
  user: { login, type: "User" },
  created_at: daysAgo(days),
  body,
});
const reminder = (days: number) => ({
  event: "commented",
  user: { login: "github-actions[bot]", type: "Bot" },
  created_at: daysAgo(days),
  body: `${MARKER}\nHey @alice`,
});
const linkedPR = (state: "open" | "closed", mergedAt: string | null) => ({
  event: "cross-referenced",
  source: {
    issue: { state, pull_request: { merged_at: mergedAt }, user: { login: "alice" } },
  },
});

async function run(assignedDaysAgo: number, timeline: unknown[] = []) {
  const issues = {
    listForRepo: vi.fn(),
    createComment: vi.fn().mockResolvedValue({}),
    removeAssignees: vi.fn().mockResolvedValue({}),
    removeLabel: vi.fn().mockResolvedValue({}),
  };
  const paginate = vi.fn(async (route: unknown) => {
    if (route === issues.listForRepo) {
      return [{ number: 7, assignees: [{ login: "alice" }] }];
    }
    if (String(route).endsWith("/events")) {
      return [{ event: "assigned", created_at: daysAgo(assignedDaysAgo) }];
    }
    return timeline;
  });

  const execute = new Function(
    "github",
    "context",
    "console",
    `return (async () => {${script}\n})();`
  );
  await execute(
    { paginate, rest: { issues } },
    { repo: { owner: "o", repo: "r" } },
    { log: vi.fn() }
  );

  return {
    comments: issues.createComment.mock.calls.map(([args]) => args.body as string),
    unassigned: issues.removeAssignees.mock.calls.length > 0,
  };
}

describe("auto-unassign workflow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing before day 5", async () => {
    expect(await run(4.9)).toEqual({ comments: [], unassigned: false });
  });

  it("reminds the assignee on day 5 without unassigning", async () => {
    const { comments, unassigned } = await run(5.1);
    expect(unassigned).toBe(false);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain(MARKER);
    expect(comments[0]).toContain("@alice");
    expect(comments[0]).toContain("unassigned in 2 days");
  });

  it("reminds only once per assignment", async () => {
    expect(await run(6.1, [reminder(1)])).toEqual({ comments: [], unassigned: false });
  });

  it("reminds again when the issue was reassigned after an older reminder", async () => {
    const { comments } = await run(5.1, [reminder(20)]);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain(MARKER);
  });

  it("ignores the marker in someone else's comment", async () => {
    const { comments } = await run(5.1, [comment("bob", 0.05, MARKER)]);
    expect(comments).toHaveLength(1);
  });

  it.each([
    ["no reminder was posted", []],
    ["the reminder got no reply", [reminder(2)]],
    ["the assignee only wrote before the reminder", [comment("alice", 3), reminder(2)]],
    ["only someone else replied", [reminder(2), comment("bob", 1)]],
  ])("unassigns on day 7 when %s", async (_name, timeline) => {
    const { comments, unassigned } = await run(7.1, timeline);
    expect(unassigned).toBe(true);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain("assigned 7 days ago with no PR opened");
  });

  it("restarts the 7 days when the assignee replies to the reminder", async () => {
    expect(await run(11, [reminder(6), comment("alice", 5.5)])).toEqual({
      comments: [],
      unassigned: false,
    });
  });

  it("unassigns 7 days after the last reply", async () => {
    const { comments, unassigned } = await run(13, [reminder(8), comment("alice", 7.1)]);
    expect(unassigned).toBe(true);
    expect(comments[0]).toContain("7 days since your last reply");
  });

  it.each([
    ["open", linkedPR("open", null)],
    ["merged", linkedPR("closed", daysAgo(1))],
  ])("leaves an issue with an %s PR alone", async (_state, pr) => {
    expect(await run(5.1, [pr])).toEqual({ comments: [], unassigned: false });
    expect(await run(9, [pr])).toEqual({ comments: [], unassigned: false });
  });

  it("does not count a PR that was closed without merging", async () => {
    expect((await run(9, [linkedPR("closed", null)])).unassigned).toBe(true);
  });

  it("runs off the busy first minutes of the hour", () => {
    for (const { cron } of workflow.on.schedule) {
      expect(Number(cron.split(" ")[0]), cron).toBeGreaterThanOrEqual(10);
    }
  });
});
