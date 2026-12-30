import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_TRACKS } from "@/lib/gamification/achievements";
import {
  DEFAULT_PUBLIC_WIDGETS,
  isStatPublic,
  publicWidgetsFrom,
} from "@/lib/gamification/stat-visibility";

const visible = (widgets: readonly string[]) =>
  ACHIEVEMENT_TRACKS.map((t) => t.id).filter((id) => isStatPublic(id, widgets));

describe("stat visibility", () => {
  it("hides exactly the stats a hidden widget covers", () => {
    expect(visible(["contributions", "opensource"])).not.toContain("streak");
    expect(visible(["streak", "opensource"])).not.toContain("commits");
    expect(visible(["streak", "contributions"])).not.toContain("opensource");
  });

  it("hides numbers a hidden stat could be worked out from", () => {
    const noCommits = visible(["streak", "opensource"]);
    // A level is mostly commits; days and repositories are counted from them.
    for (const id of ["level", "activeDays", "repos"]) {
      expect(noCommits).not.toContain(id);
    }
    expect(visible(["contributions"])).not.toContain("activeDays");
    const noOpenSource = visible(["streak", "contributions"]);
    expect(noOpenSource).not.toContain("owners");
    expect(noOpenSource).not.toContain("stars");
  });

  it("always shows what the leaderboard shows: PRs, reviews and rank", () => {
    expect(visible([])).toEqual(["prs", "reviews", "rank"]);
  });

  it("shows everything with the default widgets", () => {
    expect(visible(DEFAULT_PUBLIC_WIDGETS)).toHaveLength(
      ACHIEVEMENT_TRACKS.length
    );
  });

  it("uses the defaults only when nothing is stored", () => {
    expect(publicWidgetsFrom(null)).toEqual(DEFAULT_PUBLIC_WIDGETS);
    expect(publicWidgetsFrom(undefined)).toEqual(DEFAULT_PUBLIC_WIDGETS);
    // An empty list is a choice: hide everything.
    expect(publicWidgetsFrom([])).toEqual([]);
    expect(publicWidgetsFrom(["streak", 7])).toEqual(["streak"]);
  });
});
