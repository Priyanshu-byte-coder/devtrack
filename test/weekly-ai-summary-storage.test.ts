import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readStoredAiSummary,
  storeAiSummary,
} from "@/lib/weekly-ai-summary-storage";

const NOW = Date.parse("2026-12-04T10:00:00.000Z");
const IN_ONE_HOUR = new Date(NOW + 3_600_000);
const KEY = "devtrack:weekly-ai-summary:alice";

describe("weekly AI summary storage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("returns what was stored while the rate-limit window is open", () => {
    storeAiSummary("alice", "You shipped 14 commits.", IN_ONE_HOUR);

    expect(readStoredAiSummary("alice", NOW)).toEqual({
      text: "You shipped 14 commits.",
      rateLimitReset: IN_ONE_HOUR,
    });
  });

  it("treats GitHub logins case-insensitively", () => {
    storeAiSummary("Alice", "You shipped 14 commits.", IN_ONE_HOUR);

    expect(readStoredAiSummary("alice", NOW)?.text).toBe(
      "You shipped 14 commits."
    );
  });

  it("keeps each account's summary separate", () => {
    storeAiSummary("alice", "You shipped 14 commits.", IN_ONE_HOUR);

    expect(readStoredAiSummary("bob", NOW)).toBeNull();
  });

  it("drops the summary once the rate-limit window has passed", () => {
    storeAiSummary("alice", "You shipped 14 commits.", IN_ONE_HOUR);

    expect(readStoredAiSummary("alice", IN_ONE_HOUR.getTime())).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["null", "null"],
    ["missing text", JSON.stringify({ rateLimitReset: IN_ONE_HOUR })],
    ["empty text", JSON.stringify({ text: "", rateLimitReset: IN_ONE_HOUR })],
    ["missing reset", JSON.stringify({ text: "hi" })],
    ["invalid reset", JSON.stringify({ text: "hi", rateLimitReset: "soon" })],
  ])("ignores and removes a corrupt entry (%s)", (_label, raw) => {
    window.localStorage.setItem(KEY, raw);

    expect(readStoredAiSummary("alice", NOW)).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("does not store an empty summary or an invalid reset time", () => {
    storeAiSummary("alice", "", IN_ONE_HOUR);
    storeAiSummary("alice", "You shipped 14 commits.", new Date("nope"));

    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("stays silent when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });

    expect(() =>
      storeAiSummary("alice", "You shipped 14 commits.", IN_ONE_HOUR)
    ).not.toThrow();
    expect(readStoredAiSummary("alice", NOW)).toBeNull();
  });
});
