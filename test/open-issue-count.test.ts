import { describe, expect, it } from "vitest";
import { openIssueCountUrl, readOpenIssueCount } from "@/lib/open-issue-count";

describe("open issue counts", () => {
  it("requests only open issues", () => {
    const url = new URL(openIssueCountUrl("owner/repo"));
    expect(url.searchParams.get("q")).toBe("repo:owner/repo is:issue is:open");
    expect(url.searchParams.get("per_page")).toBe("1");
  });
  it("keeps zero distinct from missing or incomplete results", () => {
    expect(readOpenIssueCount({ total_count: 0 })).toBe(0);
    expect(
      readOpenIssueCount({ total_count: 2, incomplete_results: true })
    ).toBeNull();
    expect(readOpenIssueCount({ total_count: -1 })).toBeNull();
    expect(readOpenIssueCount(null)).toBeNull();
  });
});
