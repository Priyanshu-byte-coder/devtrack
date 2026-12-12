import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  matchesSummaryIdentity,
  readStoredAiSummary,
  storeAiSummary,
  type WeeklySummaryIdentity,
} from "@/lib/weekly-ai-summary-storage";

const NOW = Date.parse("2026-12-04T10:00:00.000Z");
const IN_ONE_HOUR = new Date(NOW + 3_600_000);
const KEY = "devtrack:weekly-ai-summary:alice";

const DEFAULT_IDENTITY: WeeklySummaryIdentity = {
  accountScope: null,
  metricsFingerprint: "snapshot-1",
};

const LINKED_IDENTITY: WeeklySummaryIdentity = {
  accountScope: "123456",
  metricsFingerprint: "snapshot-1",
};

describe("weekly AI summary storage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("returns what was stored while the rate-limit window is open", () => {
    storeAiSummary(
      "alice",
      "You shipped 14 commits.",
      IN_ONE_HOUR,
      DEFAULT_IDENTITY
    );

    expect(readStoredAiSummary("alice", NOW)).toEqual({
      text: "You shipped 14 commits.",
      rateLimitReset: IN_ONE_HOUR,
      identity: DEFAULT_IDENTITY,
    });
  });

  it("treats GitHub logins case-insensitively", () => {
    storeAiSummary(
      "Alice",
      "You shipped 14 commits.",
      IN_ONE_HOUR,
      DEFAULT_IDENTITY
    );

    expect(readStoredAiSummary("alice", NOW)?.text).toBe(
      "You shipped 14 commits."
    );
  });

  it("keeps each account's summary separate", () => {
    storeAiSummary(
      "alice",
      "You shipped 14 commits.",
      IN_ONE_HOUR,
      DEFAULT_IDENTITY
    );

    expect(readStoredAiSummary("bob", NOW)).toBeNull();
  });

  it("drops the summary once the rate-limit window has passed", () => {
    storeAiSummary(
      "alice",
      "You shipped 14 commits.",
      IN_ONE_HOUR,
      DEFAULT_IDENTITY
    );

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
    storeAiSummary("alice", "", IN_ONE_HOUR, DEFAULT_IDENTITY);

    storeAiSummary(
      "alice",
      "You shipped 14 commits.",
      new Date("nope"),
      DEFAULT_IDENTITY
    );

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
      storeAiSummary(
        "alice",
        "You shipped 14 commits.",
        IN_ONE_HOUR,
        DEFAULT_IDENTITY
      )
    ).not.toThrow();

    expect(readStoredAiSummary("alice", NOW)).toBeNull();
  });

  it("preserves the selected account and metrics identity", () => {
    storeAiSummary(
      "alice",
      "Linked account summary.",
      IN_ONE_HOUR,
      LINKED_IDENTITY
    );

    expect(readStoredAiSummary("alice", NOW)?.identity).toEqual(
      LINKED_IDENTITY
    );
  });

  it("matches an identical account and metrics snapshot", () => {
    expect(
      matchesSummaryIdentity(DEFAULT_IDENTITY, { ...DEFAULT_IDENTITY })
    ).toBe(true);
  });

  it("rejects a summary belonging to another linked account", () => {
    expect(matchesSummaryIdentity(DEFAULT_IDENTITY, LINKED_IDENTITY)).toBe(
      false
    );
  });

  it("rejects a summary generated from different metrics", () => {
    expect(
      matchesSummaryIdentity(DEFAULT_IDENTITY, {
        ...DEFAULT_IDENTITY,
        metricsFingerprint: "snapshot-2",
      })
    ).toBe(false);
  });

  it("preserves the cooldown for legacy entries without report identity", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        text: "Legacy summary.",
        rateLimitReset: IN_ONE_HOUR.toISOString(),
      })
    );

    const stored = readStoredAiSummary("alice", NOW);

    expect(stored?.rateLimitReset).toEqual(IN_ONE_HOUR);
    expect(stored?.identity).toBeNull();

    expect(
      matchesSummaryIdentity(stored?.identity ?? null, DEFAULT_IDENTITY)
    ).toBe(false);
  });

  it.each([
    { accountScope: 123456, metricsFingerprint: "snapshot-1" },
    { accountScope: "", metricsFingerprint: "snapshot-1" },
    { accountScope: null, metricsFingerprint: "" },
    { accountScope: null },
    null,
  ])(
    "rejects malformed report identity while preserving cooldown",
    (identity) => {
      window.localStorage.setItem(
        KEY,
        JSON.stringify({
          text: "Stored summary.",
          rateLimitReset: IN_ONE_HOUR.toISOString(),
          identity,
        })
      );

      const stored = readStoredAiSummary("alice", NOW);

      expect(stored?.identity).toBeNull();
      expect(stored?.rateLimitReset).toEqual(IN_ONE_HOUR);
    }
  );

  it("distinguishes combined and organization-scoped reports", () => {
    const combined: WeeklySummaryIdentity = {
      accountScope: "combined",
      metricsFingerprint: "snapshot-1",
    };

    const organization: WeeklySummaryIdentity = {
      accountScope: "org:123456:my-org",
      metricsFingerprint: "snapshot-1",
    };

    expect(matchesSummaryIdentity(combined, organization)).toBe(false);

    expect(matchesSummaryIdentity(LINKED_IDENTITY, organization)).toBe(false);
  });
});
