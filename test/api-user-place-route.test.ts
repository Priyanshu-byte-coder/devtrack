import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  resolveAppUser: vi.fn(),
  single: vi.fn(),
  update: vi.fn(),
  githubRequest: vi.fn(),
  revalidateTag: vi.fn(),
  cacheDelete: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/metrics-cache", () => ({ cacheDelete: mocks.cacheDelete }));
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("@/lib/leaderboard-places", () => ({
  LEADERBOARD_PLACES_TAG: "leaderboard-places",
  loadBoardPlaces: async () => ({
    countries: [],
    regions: [],
    cities: [{ country: "IN", region: "Gujarat", city: "Ahmedabad", count: 2 }],
    colleges: [{ name: "Nirma University", count: 3 }],
  }),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ single: mocks.single }) }),
      update: (values: unknown) => {
        mocks.update(values);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));

import { GET, PUT } from "@/app/api/user/place/route";

function put(body: unknown) {
  return PUT(
    new NextRequest("http://localhost/api/user/place", {
      method: "PUT",
      body: JSON.stringify(body),
    })
  );
}

function stored(place: Record<string, string | null>) {
  mocks.single.mockResolvedValue({
    data: {
      country: null,
      region: null,
      city: null,
      college: null,
      ...place,
    },
    error: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({
    githubId: "1",
    githubLogin: "neev",
    accessToken: "token",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  stored({});
});

describe("GET /api/user/place", () => {
  it("needs a session", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("suggests a place from GitHub while none is set", async () => {
    mocks.githubRequest.mockResolvedValue(
      new Response(
        JSON.stringify({
          location: "Ahmedabad, Gujarat, India",
          company: null,
          bio: "AI/ML Student @ Nirma University '28",
        })
      )
    );
    const body = await (await GET()).json();
    expect(body).toMatchObject({
      available: true,
      country: null,
      suggestion: {
        country: "IN",
        region: "Gujarat",
        city: "Ahmedabad",
        college: "Nirma University",
      },
      colleges: ["Nirma University"],
      cities: [{ country: "IN", region: "Gujarat", city: "Ahmedabad" }],
    });
  });

  it("suggests the city without treating a country alias as a region", async () => {
    mocks.githubRequest.mockResolvedValue(
      new Response(JSON.stringify({ location: "Yangon, Myanmar (Burma)" }))
    );
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).suggestion).toEqual({
      country: "MM",
      city: "Yangon",
    });
  });

  it("doesn't ask GitHub once a place is set", async () => {
    stored({ country: "IN", region: "Gujarat" });
    const body = await (await GET()).json();
    expect(body).toMatchObject({
      country: "IN",
      region: "Gujarat",
      suggestion: {},
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("says where the saved place came from", async () => {
    stored({ country: "IN", place_source: "github" });
    expect(await (await GET()).json()).toMatchObject({ source: "github" });
    stored({ country: "IN" });
    expect(await (await GET()).json()).toMatchObject({ source: null });
  });

  it("reports places unavailable before the migration", async () => {
    mocks.single.mockResolvedValue({ data: null, error: { code: "42703" } });
    expect(await (await GET()).json()).toEqual({ available: false });
  });
});

describe("PUT /api/user/place", () => {
  it("saves a validated place and clears the place caches", async () => {
    const res = await put({
      country: "in",
      region: "gujarat",
      city: "baroda",
      college: " Nirma University ",
    });
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({
      country: "IN",
      region: "Gujarat",
      city: "Vadodara",
      college: "Nirma University",
      place_source: "user",
    });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard-places", {
      expire: 0,
    });
    expect(await res.json()).toEqual({
      country: "IN",
      region: "Gujarat",
      city: "Vadodara",
      college: "Nirma University",
    });
  });

  it("rejects an unknown country or Indian state", async () => {
    expect((await put({ country: "XX" })).status).toBe(400);
    expect((await put({ country: "IN", region: "Atlantis" })).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("clears the old region and city when the country changes", async () => {
    stored({ country: "IN", region: "Gujarat", city: "Surat" });
    await put({ country: "DE" });
    expect(mocks.update).toHaveBeenCalledWith({
      country: "DE",
      region: null,
      city: null,
      place_source: "user",
    });
  });

  it("keeps a city sent with the new country", async () => {
    stored({ country: "IN", city: "Surat" });
    await put({ country: "DE", city: "Berlin" });
    expect(mocks.update).toHaveBeenCalledWith({
      country: "DE",
      region: null,
      city: "Berlin",
      place_source: "user",
    });
  });

  it("drops a city without a country and rejects one too long", async () => {
    await put({ city: "Pune" });
    expect(mocks.update).toHaveBeenLastCalledWith({
      city: null,
      place_source: "user",
    });
    stored({ country: "IN" });
    expect((await put({ city: "x".repeat(81) })).status).toBe(400);
  });

  it("keeps the region when the same country is sent", async () => {
    stored({ country: "IN", region: "Gujarat" });
    await put({ country: "IN", college: "" });
    expect(mocks.update).toHaveBeenCalledWith({
      country: "IN",
      college: null,
      place_source: "user",
    });
  });

  it("validates a region against the stored country", async () => {
    stored({ country: "IN" });
    expect((await put({ region: "Bavaria" })).status).toBe(400);
    stored({ country: "DE" });
    expect((await put({ region: "bavaria" })).status).toBe(200);
    expect(mocks.update).toHaveBeenLastCalledWith({
      region: "Bavaria",
      place_source: "user",
    });
  });

  it("refuses a name that can't be shown publicly, and says why", async () => {
    stored({ country: "IN" });
    for (const body of [
      { college: "Fuck University" },
      { city: "www.spam.example" },
    ]) {
      const res = await put(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "That name can't be shown on the public boards"
      );
    }
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects a body that isn't an object", async () => {
    expect((await put([1, 2])).status).toBe(400);
  });
});
