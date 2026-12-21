import { describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  rows: [] as Array<Record<string, string | boolean | null>>,
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => {
      let rows = [...database.rows];
      const order: string[] = [];
      const query = {
        select: () => query,
        eq: (key: string, value: string | boolean) => {
          rows = rows.filter((row) => row[key] === value);
          return query;
        },
        order: (key: string) => {
          order.push(key);
          return query;
        },
        limit: async (limit: number) => {
          rows.sort((a, b) => {
            for (const key of order) {
              const comparison = String(a[key]).localeCompare(String(b[key]));
              if (comparison) return comparison;
            }
            return 0;
          });
          return { data: rows.slice(0, limit), error: null };
        },
      };
      return query;
    },
  },
}));

import { loadLeaderboardPlayers } from "@/lib/leaderboard";
import {
  loadBoardPlaces,
  loadPlaceMembers,
  loadPlacePlayers,
} from "@/lib/leaderboard-places";

describe("place leaderboard cohort", () => {
  it("uses the same capped, stable cohort as the world board before filtering", async () => {
    database.rows = Array.from({ length: 1002 }, (_, index) => {
      const id = String(index).padStart(4, "0");
      return {
        id,
        github_login: `dev${id}`,
        created_at: "2026-01-01T00:00:00Z",
        is_public: true,
        leaderboard_opt_in: true,
        country: index < 1000 ? "IN" : "US",
        region: null,
        city: null,
        college: null,
      };
    }).reverse();

    const world = await loadLeaderboardPlayers();
    const members = await loadPlaceMembers();
    const places = await loadBoardPlaces();
    expect(world).toHaveLength(1000);
    expect(members.map((member) => member.github_login)).toEqual(
      world.map((player) => player.github_login)
    );
    expect(places.countries).toEqual([{ code: "IN", count: 1000 }]);
    expect(await loadPlacePlayers({ country: "US" })).toEqual(new Set());
    expect((await loadPlacePlayers({ country: "IN" })).size).toBe(1000);
  });
});
