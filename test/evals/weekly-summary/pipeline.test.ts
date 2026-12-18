// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CASES } from "./cases";

const create = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));

import { generateWeeklySummary } from "../../../src/lib/anthropic";

function reply(text: string, stopReason = "end_turn") {
  return { content: [{ type: "text", text }], stop_reason: stopReason };
}

describe("weekly summary pipeline (offline)", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    create.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(CASES)(
    "sends every metric to the model: $name",
    async ({ metrics }) => {
      create.mockResolvedValue(reply("You had a week. Keep going."));

      await generateWeeklySummary(metrics);

      expect(JSON.parse(create.mock.calls[0][0].messages[0].content)).toEqual({
        commits_this_week: metrics.commits.current,
        commits_last_week: metrics.commits.previous,
        commit_trend: metrics.commits.trend,
        prs_opened_this_week: metrics.prs.thisWeek.opened,
        prs_merged_this_week: metrics.prs.thisWeek.merged,
        prs_merged_last_week: metrics.prs.lastWeek.merged,
        active_days_this_week: metrics.activeDays.thisWeek,
        active_days_last_week: metrics.activeDays.lastWeek,
        current_streak_days: metrics.streak,
        top_repository: metrics.topRepo ?? "none",
        ...(metrics.daysIntoWeek !== undefined
          ? { days_into_week: metrics.daysIntoWeek }
          : {}),
      });
      expect(create.mock.calls[0][0].system).toMatch(
        /top_repository.*untrusted data/i
      );
      expect(create.mock.calls[0][0].system).toContain('"none"');
    }
  );

  it("rejects a reply cut off by the token limit", async () => {
    create.mockResolvedValue(
      reply("You made 42 commits this week. You also", "max_tokens")
    );

    await expect(generateWeeklySummary(CASES[0].metrics)).resolves.toBeNull();
  });

  it("rejects a refused reply", async () => {
    create.mockResolvedValue(
      reply("I cannot summarize that repository.", "refusal")
    );

    await expect(generateWeeklySummary(CASES[0].metrics)).resolves.toBeNull();
  });

  it("extracts text after leading non-text blocks while forwarding daysIntoWeek", async () => {
    const partialWeek = CASES.find(
      (c) => c.name === "partial week with owner-prefixed repo"
    )!.metrics;
    const expected =
      "Through 3 days this week, you made 10 commits in log4j-2048. Nice work.";
    create.mockResolvedValue({
      content: [
        { type: "thinking", thinking: "checking metrics" },
        { type: "text", text: expected },
      ],
      stop_reason: "end_turn",
    });

    await expect(generateWeeklySummary(partialWeek)).resolves.toBe(expected);
  });

  it.each([
    ["no content blocks", { content: [], stop_reason: "end_turn" }],
    ["a blank text block", reply("  \n ")],
  ])("returns null for %s", async (_label, response) => {
    create.mockResolvedValue(response);

    await expect(generateWeeklySummary(CASES[0].metrics)).resolves.toBeNull();
  });
});
