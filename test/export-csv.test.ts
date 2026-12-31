import { describe, expect, it } from "vitest";
import { buildCsv, escapeCsvCell } from "../src/lib/export/csv";
import { EMPTY, SAMPLE } from "./export-fixture";

describe("buildCsv", () => {
  it("writes every section of a full report", () => {
    expect(buildCsv(SAMPLE)).toBe(`Report Summary
Generated on,"Feb 6, 2026, 9:30 AM"
GitHub user,@alice
Total commits,20
Active coding days,3
Best commit day,"Jan 11, 2026"
Highest commits in one day,12
Total goals,3
Average goal progress,46.7%

PR Metrics
Open,Merged,Median Hours to Merge,Merge Rate
3,15,4.5,83.3%

Insights
Insight
"Most productive day: Jan 11, 2026 with 12 commits."
You were active on 3 different days in this report.
1 goals are currently not started.

Goals Tracker
Goal Title,Current,Target,Progress (%),Status
Write docs,10,10,100.0%,Completed
"Fix ""Bug #1"", commas",8,20,40.0%,In Progress
Refactor,0,5,0.0%,Not Started

Commit Activity
Date,Commits
"Jan 10, 2026",5
"Jan 11, 2026",12
"Feb 5, 2026",3

Monthly Summary
Month,Total Commits,Active Days,Best Day
Jan 2026,17,2,"Jan 11, 2026"
Feb 2026,3,1,"Feb 5, 2026"

Goal Status Overview
Completed,In Progress,Not Started
1,1,1
`);
  });

  it("leaves out the name, rows and sections it has no data for", () => {
    expect(buildCsv(EMPTY)).toBe(`Report Summary
Generated on,"Feb 6, 2026, 9:30 AM"
Total commits,0
Active coding days,0
Best commit day,-
Highest commits in one day,0
Total goals,0
Average goal progress,0.0%

PR Metrics
Open,Merged,Median Hours to Merge,Merge Rate

Insights
Insight
No active commit days were captured in this report.
No goals were included in this export.

Goal Status Overview
Completed,In Progress,Not Started
0,0,0
`);
  });
});

describe("escapeCsvCell", () => {
  it("quotes commas, quotes and line breaks only", () => {
    expect(escapeCsvCell("a\nb")).toBe('"a\nb"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("plain")).toBe("plain");
    expect(escapeCsvCell(7)).toBe("7");
  });
});
