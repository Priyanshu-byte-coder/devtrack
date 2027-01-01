import { beforeEach, describe, expect, it } from "vitest";
import { clearUserStorage, readUserItem } from "@/components/user-storage";

describe("user storage", () => {
  beforeEach(() => window.localStorage.clear());

  it("never overwrites a user's value with the old shared one", () => {
    window.localStorage.setItem("key:42", "mine");
    window.localStorage.setItem("key", "shared");

    expect(readUserItem("key:42", "key")).toBe("mine");
    expect(window.localStorage.getItem("key")).toBeNull();
  });

  it("removes goals and AI summaries on sign-out, keeps bookmarks and preferences", () => {
    for (const key of [
      "devtrack_today_goal_42:2026-12-31",
      "devtrack_today_goal_2026-12-30",
      "devtrack_bookmarked_repos:42",
      "devtrack_bookmarked_repos",
      "devtrack:weekly-ai-summary:alice",
      "theme",
      "devtrack_dashboard_range",
    ]) {
      window.localStorage.setItem(key, "x");
    }

    clearUserStorage();

    expect(Object.keys(window.localStorage).sort()).toEqual([
      "devtrack_bookmarked_repos",
      "devtrack_bookmarked_repos:42",
      "devtrack_dashboard_range",
      "theme",
    ]);
  });

  it("also removes bookmarks when the account is deleted", () => {
    for (const key of ["devtrack_bookmarked_repos:42", "theme"]) {
      window.localStorage.setItem(key, "x");
    }

    clearUserStorage({ includeBookmarks: true });

    expect(Object.keys(window.localStorage)).toEqual(["theme"]);
  });
});
