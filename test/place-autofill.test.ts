import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sign-in fills the place boards from the GitHub profile, but never over a
 * place the player saved in Settings.
 */
const mocks = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  error: null as { code: string } | null,
  update: vi.fn(),
  beforeWrite: null as (() => void) | null,
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("@/lib/leaderboard-places", () => ({
  LEADERBOARD_PLACES_TAG: "leaderboard-places",
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: mocks.row, error: mocks.error }),
        }),
      }),
      update: (values: unknown) => {
        mocks.update(values);
        let guarded = false;
        const query = {
          eq: () => query,
          or: (filter: string) => {
            guarded = filter === "place_source.is.null,place_source.eq.github";
            return query;
          },
          select: () => query,
          maybeSingle: async () => {
            mocks.beforeWrite?.();
            if (guarded && mocks.row?.place_source === "user")
              return { data: null, error: null };
            if (mocks.row) Object.assign(mocks.row, values);
            return { data: mocks.row ? { id: "user-1" } : null, error: null };
          },
        };
        return query;
      },
    }),
  },
}));

import {
  autofillPlaceFromGitHub,
  placeFromGitHubProfile,
} from "@/lib/place-autofill";
import { isConfidentCollege } from "@/lib/places";

const NOTHING = { country: null, region: null, city: null, college: null };
const AHMEDABAD = {
  location: "Ahmedabad, Gujarat, India",
  company: null,
  bio: "AI/ML Student @ Nirma University '28",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.row = { ...NOTHING, place_source: null };
  mocks.error = null;
  mocks.beforeWrite = null;
});

describe("placeFromGitHubProfile", () => {
  it("reads location, company and bio", () => {
    expect(placeFromGitHubProfile(AHMEDABAD)).toEqual({
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
    });
    expect(placeFromGitHubProfile({ location: "Berlin, Germany" })).toEqual({
      country: "DE",
      region: null,
      city: "Berlin",
      college: null,
    });
  });

  it("keeps only colleges that read like a name", () => {
    for (const good of [
      "Nirma University",
      "IIT Bombay",
      "NIT TRICHY",
      "Sardar Vallabhbhai National Institute of Technology",
      "IEC college of engineering and technology",
    ]) {
      expect(isConfidentCollege(good), good).toBe(true);
    }
    for (const bad of [
      "I am a university student pursuing BTech in Computer Science",
      "Built production apps & college platforms",
      "Amazon ML Summer School",
      "Indian Institute of Technology (IIT)",
      "IIIT KOTA CSE 2023-",
      "IIT Madras BS Data Science and Applications.",
      "Jadavpur University in the department of Electronics",
      "Intern at Carnegie Mellon University",
    ]) {
      expect(isConfidentCollege(bad), bad).toBe(false);
    }
    expect(
      placeFromGitHubProfile({
        bio: "Built production apps & college platforms",
      }).college
    ).toBeNull();
  });

  it("gives nothing for a profile without a place", () => {
    expect(
      placeFromGitHubProfile({ location: "The Internet", company: "@vercel" })
    ).toEqual(NOTHING);
  });
});

describe("autofillPlaceFromGitHub", () => {
  it("fills an empty place from the profile", async () => {
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe("saved");
    expect(mocks.update).toHaveBeenCalledWith({
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
      place_source: "github",
    });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard-places", {
      expire: 0,
    });
  });

  it("never touches a place saved in Settings", async () => {
    mocks.row = { ...NOTHING, country: "DE", place_source: "user" };
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe("skipped");
    mocks.row = { ...NOTHING, place_source: "user" };
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe("skipped");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("preserves a Settings save made after the autofill read", async () => {
    for (const source of [null, "github"]) {
      mocks.row = { ...NOTHING, place_source: source };
      mocks.beforeWrite = () => {
        mocks.row = {
          ...NOTHING,
          country: "DE",
          city: "Berlin",
          place_source: "user",
        };
      };
      expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe(
        "skipped"
      );
      expect(mocks.row).toMatchObject({
        country: "DE",
        city: "Berlin",
        place_source: "user",
      });
      expect(mocks.revalidateTag).not.toHaveBeenCalled();
    }
  });

  it("does not report a save when the user row disappears", async () => {
    mocks.beforeWrite = () => {
      mocks.row = null;
    };
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe("skipped");
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("follows the profile when the place came from GitHub", async () => {
    mocks.row = {
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
      place_source: "github",
    };
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe(
      "unchanged"
    );
    expect(mocks.update).not.toHaveBeenCalled();

    expect(
      await autofillPlaceFromGitHub("user-1", { location: "Pune, India" })
    ).toBe("saved");
    expect(mocks.update).toHaveBeenLastCalledWith({
      country: "IN",
      region: "Maharashtra",
      city: "Pune",
      college: null,
      place_source: "github",
    });
  });

  it("clears a GitHub place the profile no longer shows", async () => {
    mocks.row = { ...NOTHING, country: "IN", place_source: "github" };
    expect(await autofillPlaceFromGitHub("user-1", { location: "" })).toBe(
      "cleared"
    );
    expect(mocks.update).toHaveBeenCalledWith({
      ...NOTHING,
      place_source: null,
    });
  });

  it("leaves an empty row alone when the profile says nothing", async () => {
    expect(await autofillPlaceFromGitHub("user-1", {})).toBe("unchanged");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("skips quietly before the migration", async () => {
    mocks.row = null;
    mocks.error = { code: "42703" };
    expect(await autofillPlaceFromGitHub("user-1", AHMEDABAD)).toBe("skipped");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
