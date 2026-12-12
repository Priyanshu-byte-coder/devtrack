import { describe, it, expect } from "vitest";
import {
  mergeTimeLabel,
  NO_TOP_REPO,
  personalityReportPrompt,
  weeklyProductivityPrompt,
} from "@/lib/ai-prompts";

describe("weeklyProductivityPrompt", () => {
  it("generates a prompt correctly with the provided metrics", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 5,
      currentStreak: 7,
      totalCommits: 42,
      prsMerged: 3,
      prsOpen: 1,
      medianMergeTimeDays: 2.5,
      topRepoName: "devtrack",
      trendLabel: "+15%",
    });

    expect(prompt).toContain("Active coding days (90d): 5");
    expect(prompt).toContain("Current streak: 7 days");
    expect(prompt).toContain("Total commits (90d): 42");
    expect(prompt).toContain("PRs merged (30d): 3, open now: 1");
    expect(prompt).toContain("Median PR merge time (30d): 2.5 days");
    expect(prompt).toContain("Top repository: devtrack");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): +15%"
    );
    expect(prompt).toContain("Write a warm, concise 3-sentence summary.");
  });

  // Edge case: Zero values
  it("handles zero active days", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 0,
      currentStreak: 0,
      totalCommits: 10,
      prsMerged: 0,
      prsOpen: 0,
      medianMergeTimeDays: 1.0,
      topRepoName: "repo",
      trendLabel: "0%",
    });

    expect(prompt).toContain("Active coding days (90d): 0");
    expect(prompt).toContain("Current streak: 0 days");
    expect(prompt).toContain("PRs merged (30d): 0, open now: 0");
    expect(prompt).toMatch(/Median PR merge time \(30d\): 1\.0 days/);
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): 0%"
    );
  });

  it("handles zero total commits", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 3,
      currentStreak: 2,
      totalCommits: 0,
      prsMerged: 1,
      prsOpen: 2,
      medianMergeTimeDays: 0.5,
      topRepoName: "my-repo",
      trendLabel: "-50%",
    });

    expect(prompt).toContain("Total commits (90d): 0");
    expect(prompt).toContain("Active coding days (90d): 3");
    expect(prompt).toContain("PRs merged (30d): 1, open now: 2");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): -50%"
    );
  });

  it("handles zero PRs merged", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 2,
      currentStreak: 1,
      totalCommits: 5,
      prsMerged: 0,
      prsOpen: 3,
      medianMergeTimeDays: null,
      topRepoName: "project",
      trendLabel: "-10%",
    });

    expect(prompt).toContain("PRs merged (30d): 0, open now: 3");
    expect(prompt).toContain("Total commits (90d): 5");
  });

  // Edge case: Zero median merge time
  it("handles zero median merge time days", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 7,
      currentStreak: 5,
      totalCommits: 50,
      prsMerged: 5,
      prsOpen: 0,
      medianMergeTimeDays: 0,
      topRepoName: "fast-repo",
      trendLabel: "+100%",
    });

    expect(prompt).toContain("Median PR merge time (30d): under 1 hour");
    expect(prompt).not.toContain("0.0 days");
    expect(prompt).toContain("PRs merged (30d): 5, open now: 0");
  });

  // Edge case: Large numbers
  it("handles very large commit count", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 7,
      currentStreak: 365,
      totalCommits: 99999,
      prsMerged: 999,
      prsOpen: 100,
      medianMergeTimeDays: 50.0,
      topRepoName: "large-project",
      trendLabel: "+500%",
    });

    expect(prompt).toContain("Total commits (90d): 99999");
    expect(prompt).toContain("Current streak: 365 days");
    expect(prompt).toContain("PRs merged (30d): 999, open now: 100");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): +500%"
    );
  });

  it("handles large median merge time", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 5,
      currentStreak: 10,
      totalCommits: 100,
      prsMerged: 2,
      prsOpen: 5,
      medianMergeTimeDays: 365.5,
      topRepoName: "slow-repo",
      trendLabel: "-25%",
    });

    expect(prompt).toContain("Median PR merge time (30d): 365.5 days");
  });

  // Edge case: Negative streak values
  it("handles negative current streak", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 1,
      currentStreak: -1,
      totalCommits: 3,
      prsMerged: 0,
      prsOpen: 1,
      medianMergeTimeDays: 2.0,
      topRepoName: "test-repo",
      trendLabel: "-100%",
    });

    expect(prompt).toContain("Current streak: -1 days");
    expect(prompt).toContain("Active coding days (90d): 1");
  });

  // Edge case: Empty string for topRepoName
  it("handles empty repository name", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 4,
      currentStreak: 3,
      totalCommits: 25,
      prsMerged: 2,
      prsOpen: 1,
      medianMergeTimeDays: 1.5,
      topRepoName: "",
      trendLabel: "+20%",
    });

    expect(prompt).toContain("Top repository: ");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): +20%"
    );
  });

  // Edge case: Very long trendLabel
  it("handles very long trend label string", () => {
    const longTrend =
      "Exceptional growth exceeding all expectations with remarkable improvements across all metrics";
    const prompt = weeklyProductivityPrompt({
      activeDays: 6,
      currentStreak: 15,
      totalCommits: 150,
      prsMerged: 8,
      prsOpen: 2,
      medianMergeTimeDays: 1.2,
      topRepoName: "awesome-project",
      trendLabel: longTrend,
    });

    expect(prompt).toContain(
      `Activity trend (commits, last 45 days vs the 45 days before): ${longTrend}`
    );
    expect(prompt).toContain("Total commits (90d): 150");
  });

  // Edge case: All zeros scenario (minimal activity)
  it("handles minimal activity with all zeros except required fields", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 0,
      currentStreak: 0,
      totalCommits: 0,
      prsMerged: 0,
      prsOpen: 0,
      medianMergeTimeDays: null,
      topRepoName: "",
      trendLabel: "0%",
    });

    expect(prompt).toContain("Active coding days (90d): 0");
    expect(prompt).toContain("Current streak: 0 days");
    expect(prompt).toContain("Total commits (90d): 0");
    expect(prompt).toContain("PRs merged (30d): 0, open now: 0");
    expect(prompt).toContain("Median PR merge time (30d): no PRs merged");
    expect(prompt).toContain("Top repository: ");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): 0%"
    );
  });

  // Edge case: Decimal precision for the median merge time
  it("correctly formats decimal values for the median merge time", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 5,
      currentStreak: 4,
      totalCommits: 30,
      prsMerged: 2,
      prsOpen: 1,
      medianMergeTimeDays: 3.456789,
      topRepoName: "precision-test",
      trendLabel: "+5%",
    });

    expect(prompt).toContain("Median PR merge time (30d): 3.5 days");
  });

  // Edge case: Very small decimal values
  it("handles very small decimal median merge time", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 7,
      currentStreak: 7,
      totalCommits: 70,
      prsMerged: 10,
      prsOpen: 0,
      medianMergeTimeDays: 0.1,
      topRepoName: "fast-merge-repo",
      trendLabel: "+30%",
    });

    expect(prompt).toContain("Median PR merge time (30d): 2 hours");
  });

  // Edge case: Negative trend label (valid business scenario)
  it("handles negative trend label string", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 3,
      currentStreak: 2,
      totalCommits: 15,
      prsMerged: 1,
      prsOpen: 2,
      medianMergeTimeDays: 3.0,
      topRepoName: "declining-project",
      trendLabel: "-75%",
    });

    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before): -75%"
    );
  });

  // Boundary test: Single character repo name
  it("handles single character repository name", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 1,
      currentStreak: 1,
      totalCommits: 1,
      prsMerged: 1,
      prsOpen: 0,
      medianMergeTimeDays: 0.1,
      topRepoName: "a",
      trendLabel: "+1%",
    });

    expect(prompt).toContain("Top repository: a");
  });

  // Integration test: Prompt structure integrity across edge cases
  it("maintains valid prompt structure with extreme values", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 0,
      currentStreak: -999,
      totalCommits: 999999,
      prsMerged: 0,
      prsOpen: 0,
      medianMergeTimeDays: 0.001,
      topRepoName: "",
      trendLabel: "EXTREME_VOLATILITY",
    });

    expect(prompt).toContain("You are a senior engineering mentor");
    expect(prompt).toContain("Here is their data:");
    expect(prompt).toContain("Active coding days (90d):");
    expect(prompt).toContain("Current streak:");
    expect(prompt).toContain("Total commits (90d):");
    expect(prompt).toContain("PRs merged (30d):");
    expect(prompt).toContain("Median PR merge time (30d):");
    expect(prompt).toContain("Top repository:");
    expect(prompt).toContain(
      "Activity trend (commits, last 45 days vs the 45 days before):"
    );
    expect(prompt).toContain("Write a warm, concise 3-sentence summary");
  });

  it("says no PRs were merged instead of a 0.0-day merge time", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 12,
      currentStreak: 2,
      totalCommits: 40,
      prsMerged: 0,
      prsOpen: 2,
      medianMergeTimeDays: null,
      topRepoName: "repo",
      trendLabel: "+5%",
    });

    expect(prompt).toContain("Median PR merge time (30d): no PRs merged");
    expect(prompt).not.toMatch(/merge time[^\n]*\d+\.\d days/);
  });

  it("states the period of every count instead of calling it the past week", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 30,
      currentStreak: 4,
      totalCommits: 120,
      prsMerged: 3,
      prsOpen: 1,
      medianMergeTimeDays: 1.5,
      topRepoName: "repo",
      trendLabel: "+5%",
    });

    expect(prompt).not.toMatch(/past week/i);
    expect(prompt).not.toMatch(/weekly/i);
    expect(prompt).toContain(
      "Use only the figures above, for the periods they state."
    );
  });
});

describe("mergeTimeLabel", () => {
  it.each([
    [0, "under 1 hour"],
    [0.4 / 24, "under 1 hour"],
    [1 / 24, "1 hour"],
    [5 / 24, "5 hours"],
    [23 / 24, "23 hours"],
    [1, "1.0 days"],
    [1.5, "1.5 days"],
    [365.5, "365.5 days"],
  ])("states %f days as %s", (days, label) => {
    expect(mergeTimeLabel(days)).toBe(label);
  });

  // /api/ai-insights and /api/personality send whole hours / 24, so a median
  // of up to about an hour used to reach the model as "0.0 days".
  it.each([0, 1])(
    "never tells the model PRs merged in 0.0 days (median of %i whole hours)",
    (hours) => {
      const weekly = weeklyProductivityPrompt({
        activeDays: 12,
        currentStreak: 2,
        totalCommits: 40,
        prsMerged: 9,
        prsOpen: 0,
        medianMergeTimeDays: hours / 24,
        topRepoName: "repo",
        trendLabel: "+5%",
      });

      expect(weekly).not.toMatch(/merge time[^\n]*\b0\.0 days/);
      expect(weekly).toContain(
        `Median PR merge time (30d): ${hours === 0 ? "under 1 hour" : "1 hour"}`
      );
    }
  );
});

describe("personalityReportPrompt merge time", () => {
  const base = {
    workingStyle: "Night Owl",
    commitPattern: "Steady",
    collaborationStyle: "Solo",
    perfectionismScore: 40,
    prsReviewed: 0,
    changesRequested: 0,
    nightCommitPct: 60,
    morningCommitPct: 10,
    totalCommits: 80,
    activeDays: 20,
    longestStreak: 6,
    topRepoName: "repo",
    repoCount: 3,
  };

  it("gives the 30-day median when PRs were merged", () => {
    const prompt = personalityReportPrompt({
      ...base,
      prsMerged: 4,
      medianMergeTimeDays: 1.25,
    });

    expect(prompt).toContain(
      "PRs merged (30d): 4, median merge time (30d): 1.3 days"
    );
  });

  it("gives a median under a day in hours instead of a 0.0-day merge time", () => {
    const withinMinutes = personalityReportPrompt({
      ...base,
      prsMerged: 9,
      medianMergeTimeDays: 0,
    });
    const withinHours = personalityReportPrompt({
      ...base,
      prsMerged: 9,
      medianMergeTimeDays: 6 / 24,
    });

    expect(withinMinutes).toContain(
      "PRs merged (30d): 9, median merge time (30d): under 1 hour"
    );
    expect(withinMinutes).not.toMatch(/merge time[^\n]*0\.0 days/);
    expect(withinHours).toContain(
      "PRs merged (30d): 9, median merge time (30d): 6 hours"
    );
  });

  it("says no PRs were merged instead of a 0.0-day merge time", () => {
    const prompt = personalityReportPrompt({
      ...base,
      prsMerged: 0,
      medianMergeTimeDays: null,
    });

    expect(prompt).toContain(
      "PRs merged (30d): 0, no PRs merged in the last 30 days"
    );
    expect(prompt).not.toMatch(/merge time[^\n]*0\.0 days/);
  });
});

describe("personalityReportPrompt perfectionism basis", () => {
  it("says the score comes from reviews given, with the counts", () => {
    const prompt = personalityReportPrompt({
      workingStyle: "Night Owl",
      commitPattern: "Steady",
      collaborationStyle: "Solo",
      perfectionismScore: 40,
      prsReviewed: 7,
      changesRequested: 2,
      nightCommitPct: 60,
      morningCommitPct: 10,
      totalCommits: 80,
      activeDays: 20,
      longestStreak: 6,
      prsMerged: 0,
      medianMergeTimeDays: null,
      topRepoName: "repo",
      repoCount: 3,
    });

    expect(prompt).toContain(
      "Perfectionism score: 40/100 (based on reviewing others' PRs and coding consistency; PRs reviewed (30d): 7, reviews requesting changes (30d): 2)"
    );
    expect(prompt).not.toContain("PR review thoroughness");
  });
});

describe("weeklyProductivityPrompt reply language", () => {
  const params = {
    activeDays: 5,
    currentStreak: 7,
    totalCommits: 42,
    prsMerged: 3,
    prsOpen: 1,
    medianMergeTimeDays: 2.5,
    topRepoName: "devtrack",
    trendLabel: "+15%",
  };

  it("is unchanged for English", () => {
    expect(weeklyProductivityPrompt({ ...params, locale: "en" })).toBe(
      weeklyProductivityPrompt(params)
    );
  });

  it("asks for the summary in the user's language and keeps the data", () => {
    const prompt = weeklyProductivityPrompt({ ...params, locale: "hi" });
    expect(prompt).toContain("Write your entire reply in Hindi (हिन्दी)");
    expect(prompt).toContain("Top repository: devtrack");
    expect(prompt).toContain("Total commits (90d): 42");
  });
});

describe("personalityReportPrompt", () => {
  it("names the after-9pm and before-9am windows as the member's local time", () => {
    const prompt = personalityReportPrompt({
      workingStyle: "Night Owl",
      commitPattern: "Sprinter",
      collaborationStyle: "Team Player",
      perfectionismScore: 62,
      prsReviewed: 0,
      changesRequested: 0,
      nightCommitPct: 40,
      morningCommitPct: 10,
      totalCommits: 120,
      activeDays: 30,
      longestStreak: 9,
      prsMerged: 6,
      medianMergeTimeDays: 1.5,
      topRepoName: "devtrack",
      repoCount: 4,
    });

    // The night and morning numbers come from edgeHours (#4449), measured in
    // the member's own time zone, so the prompt names those hours as local.
    expect(prompt).toContain("40% of commits after 9pm");
    expect(prompt).toContain("10% before 9am");
    expect(prompt).toContain("in their local time");
    expect(prompt).not.toMatch(/10pm|6am|noon/);
  });
});

describe("prompts without repository activity", () => {
  it("weekly summary says there is no top repository instead of a placeholder name", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 0,
      currentStreak: 0,
      totalCommits: 0,
      prsMerged: 0,
      prsOpen: 0,
      medianMergeTimeDays: null,
      topRepoName: null,
      trendLabel: "+0%",
    });

    expect(prompt).toContain(`Top repository: ${NO_TOP_REPO}`);
    expect(prompt).not.toContain("Top repository: unknown");
  });

  it("personality report drops the repo count when there is no top repository", () => {
    const prompt = personalityReportPrompt({
      workingStyle: "9-to-5 Developer",
      commitPattern: "Marathoner",
      collaborationStyle: "Solo Coder",
      perfectionismScore: 0,
      prsReviewed: 0,
      changesRequested: 0,
      nightCommitPct: 0,
      morningCommitPct: 0,
      totalCommits: 0,
      activeDays: 0,
      longestStreak: 0,
      prsMerged: 0,
      medianMergeTimeDays: null,
      topRepoName: null,
      repoCount: 0,
    });

    expect(prompt).toContain(`Top repository: ${NO_TOP_REPO}`);
    expect(prompt).not.toContain("your top repo");
    expect(prompt).not.toContain("active across 0 repos");
  });
});
