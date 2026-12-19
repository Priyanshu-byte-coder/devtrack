// @vitest-environment node
import { describe, it, expect } from "vitest";
import { syncStatusLabel } from "@/lib/sync-status";

const now = new Date("2026-12-19T12:00:00Z");

describe("syncStatusLabel", () => {
  it("says not synced yet when there is no checkpoint", () => {
    expect(syncStatusLabel(null, now)).toBe("Not synced yet");
    expect(syncStatusLabel("not-a-date", now)).toBe("Not synced yet");
  });

  it("labels recent syncs by age", () => {
    expect(syncStatusLabel("2026-12-19T11:59:30Z", now)).toBe("Synced just now");
    expect(syncStatusLabel("2026-12-19T11:45:00Z", now)).toBe("Synced 15m ago");
    expect(syncStatusLabel("2026-12-19T09:00:00Z", now)).toBe("Synced 3h ago");
    expect(syncStatusLabel("2026-12-17T12:00:00Z", now)).toBe("Synced 2d ago");
  });
});