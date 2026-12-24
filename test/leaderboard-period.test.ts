import { describe, expect, it } from "vitest";
import {
  leaderboardWeekLabel,
  leaderboardWeekStart,
} from "@/lib/leaderboard-period";

const at = (iso: string) => Date.parse(iso);
// Intl may put thin spaces around the dash in cross-month ranges.
const plain = (s: string) => s.replace(/\s/g, " ");

describe("leaderboardWeekLabel", () => {
  it("names the seven UTC days ending today, not the week that starts today", () => {
    // A digest sent on Monday 21 December covers 15 to 21 December.
    expect(leaderboardWeekLabel(at("2026-12-21T14:54:44Z"))).toBe(
      "15–21 December 2026"
    );
  });

  it("starts on the same day as leaderboardWeekStart", () => {
    const now = at("2026-06-03T09:00:00Z");
    expect(leaderboardWeekStart(now)).toBe("2026-05-28");
    expect(plain(leaderboardWeekLabel(now))).toBe("28 May – 3 June 2026");
  });

  it("shows both years when the week crosses New Year", () => {
    expect(plain(leaderboardWeekLabel(at("2027-01-03T23:59:00Z")))).toBe(
      "28 December 2026 – 3 January 2027"
    );
  });

  it("uses UTC days whatever the time of day", () => {
    expect(leaderboardWeekLabel(at("2026-12-21T00:00:00Z"))).toBe(
      leaderboardWeekLabel(at("2026-12-21T23:59:59Z"))
    );
  });
});
