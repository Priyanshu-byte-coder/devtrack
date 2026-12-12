import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory streak_milestones table that behaves like PostgREST with
// ignoreDuplicates: an existing (user_id, streak_count) row is skipped, and
// .select() returns only the rows this call inserted.
const { rows, upsert, dbError, dispatch } = vi.hoisted(() => {
  const rows = new Set<string>();
  const dbError = { current: null as null | { message: string } };
  const upsert = vi.fn(
    (
      row: { user_id: string; streak_count: number },
      options: { onConflict: string; ignoreDuplicates?: boolean }
    ) => ({
      select: vi.fn(async () => {
        if (dbError.current) return { data: null, error: dbError.current };
        const key = `${row.user_id}:${row.streak_count}`;
        if (rows.has(key)) {
          return {
            data: options.ignoreDuplicates ? [] : [{ id: key }],
            error: null,
          };
        }
        rows.add(key);
        return { data: [{ id: key }], error: null };
      }),
    })
  );
  const dispatch = vi.fn(async () => {});
  return { rows, upsert, dbError, dispatch };
});

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: vi.fn(() => ({ upsert })) },
}));
vi.mock("@/lib/webhooks", () => ({ dispatchToAllWebhooks: dispatch }));

import { checkAndRecordMilestone } from "@/lib/streak-milestone";

beforeEach(() => {
  rows.clear();
  dbError.current = null;
  upsert.mockClear();
  dispatch.mockClear();
});

describe("checkAndRecordMilestone", () => {
  it("fires the milestone webhook the first time a milestone is reached", async () => {
    await checkAndRecordMilestone("user-1", 7);

    // Once for each name a webhook can subscribe to.
    expect(dispatch).toHaveBeenCalledTimes(2);
    for (const event of ["streak.milestone", "streak.milestone_reached"])
      expect(dispatch).toHaveBeenCalledWith(
        "user-1",
        event,
        expect.objectContaining({ streakCount: 7 })
      );
  });

  it("does not fire again when the same milestone is checked on later page loads", async () => {
    await checkAndRecordMilestone("user-1", 14);
    await checkAndRecordMilestone("user-1", 14);
    await checkAndRecordMilestone("user-1", 14);

    expect(upsert).toHaveBeenCalledTimes(3);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("fires once for each new milestone", async () => {
    await checkAndRecordMilestone("user-1", 7);
    await checkAndRecordMilestone("user-1", 14);
    await checkAndRecordMilestone("user-2", 7);

    expect(dispatch).toHaveBeenCalledTimes(6);
  });

  it("does not fire when the database write fails", async () => {
    dbError.current = { message: "connection reset" };

    await checkAndRecordMilestone("user-1", 21);

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("skips streaks that are not a weekly milestone", async () => {
    for (const streak of [0, 1, 6, 8, 13, 15]) {
      await checkAndRecordMilestone("user-1", streak);
    }

    expect(upsert).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not throw when a webhook dispatch fails", async () => {
    dispatch.mockRejectedValueOnce(new Error("webhook down"));

    await expect(
      checkAndRecordMilestone("user-1", 28)
    ).resolves.toBeUndefined();
  });
});
