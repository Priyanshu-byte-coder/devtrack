import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, { rows: any[]; error?: { code: string } }>,
}));

/** Filters and picks columns like the database, so a wrong key finds nothing. */
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: (columns: string) => {
        const { rows, error = null } = db.tables[table];
        let found = rows;
        const pick = (row: any) =>
          Object.fromEntries(columns.split(", ").map((c) => [c, row[c]]));
        const query = {
          eq(column: string, value: string) {
            found = found.filter((row) => row[column] === value);
            return query;
          },
          order: async () => ({ data: error ? null : found.map(pick), error }),
          maybeSingle: async () => ({
            data: !error && found[0] ? pick(found[0]) : null,
            error,
          }),
        };
        return query;
      },
    }),
  },
}));

import { readAccountRecords } from "@/lib/export-account-records";

const SOURCE = {
  source: "whatsapp",
  medium: "community",
  campaign: "woc",
  link_code: "woc-group",
  referrer_host: null,
  landing: "wrapped",
  created_at: "2027-01-02T00:00:00Z",
};
const EMPTY = {
  signupSource: null,
  activeDays: [],
  leaderboardBlock: null,
  leaderboardReview: null,
};

beforeEach(() => {
  db.tables = {
    signup_sources: {
      rows: [{ ...SOURCE, user_id: "u1", via_user_id: "u-friend" }],
    },
    user_activity_days: {
      rows: [
        { user_id: "u1", day: "2027-01-02" },
        { user_id: "u2", day: "2027-01-01" },
      ],
    },
    leaderboard_blocks: {
      rows: [
        {
          github_id: "101",
          reason: "Automated commits",
          created_at: "2027-01-03T00:00:00Z",
          blocked_by: "admin-id",
        },
      ],
    },
    admin_reviews: {
      rows: [
        {
          user_id: "u1",
          note: "Squashes late",
          created_at: "2027-01-04T00:00:00Z",
          reviewed_by: "admin-id",
        },
      ],
    },
  };
});

describe("account records in an export", () => {
  it("holds this person's own, and nobody else's identity", async () => {
    const records = await readAccountRecords("u1", "101");
    expect(records).toEqual({
      signupSource: { ...SOURCE, through_a_member: true },
      activeDays: ["2027-01-02"],
      leaderboardBlock: {
        reason: "Automated commits",
        created_at: "2027-01-03T00:00:00Z",
      },
      leaderboardReview: {
        note: "Squashes late",
        created_at: "2027-01-04T00:00:00Z",
      },
    });
    expect(JSON.stringify(records)).not.toMatch(/u-friend|admin-id/);
  });

  it("is empty for someone without any", async () => {
    expect(await readAccountRecords("u3", "103")).toEqual(EMPTY);
  });

  it("works before the tables exist, but reports a failed read", async () => {
    for (const code of ["PGRST205", "42P01"]) {
      for (const table of Object.values(db.tables)) table.error = { code };
      expect(await readAccountRecords("u1", "101")).toEqual(EMPTY);
    }
    for (const name of Object.keys(db.tables)) {
      for (const table of Object.values(db.tables)) table.error = undefined;
      db.tables[name].error = { code: "57014" };
      await expect(readAccountRecords("u1", "101"), name).rejects.toThrow();
    }
  });
});
