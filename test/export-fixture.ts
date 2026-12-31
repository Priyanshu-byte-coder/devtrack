import type { ExportData } from "../src/lib/export/types";

export const SAMPLE: ExportData = {
  reportName: "alice",
  generatedAt: "Feb 6, 2026, 9:30 AM",
  prData: { open: 3, merged: 15, avgReviewHours: 4.5, mergeRate: "83.3%" },
  goalsData: [
    { id: "1", title: "Write docs", target: 10, current: 10 },
    { id: "2", title: 'Fix "Bug #1", commas', target: 20, current: 8 },
    { id: "3", title: "Refactor", target: 5, current: 0 },
  ],
  contribData: [
    { day: "2026-01-10", commits: 5 },
    { day: "2026-01-11", commits: 12 },
    { day: "2026-02-05", commits: 3 },
  ],
};

export const EMPTY: ExportData = {
  reportName: "",
  generatedAt: "Feb 6, 2026, 9:30 AM",
  prData: null,
  goalsData: [],
  contribData: [],
};
