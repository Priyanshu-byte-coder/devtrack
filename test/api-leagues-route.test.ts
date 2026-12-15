import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as createLeague } from "@/app/api/leagues/route";
import { POST as joinLeague } from "@/app/api/leagues/join/route";
import { POST as rotateInvite } from "@/app/api/leagues/[id]/invite/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  getMyLeagues: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

vi.mock("@/lib/leagues", () => ({
  getMyLeagues: mocks.getMyLeagues,
}));

function hashOf(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("leagues routes", () => {
  const captured: {
    leagueInsert: Record<string, unknown> | null;
    memberInsert: Record<string, unknown> | null;
    leagueUpdate: Record<string, unknown> | null;
  } = { leagueInsert: null, memberInsert: null, leagueUpdate: null };

  let memberInsertError: { code: string } | null;

  beforeEach(() => {
    vi.clearAllMocks();
    captured.leagueInsert = null;
    captured.memberInsert = null;
    captured.leagueUpdate = null;
    memberInsertError = null;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "leagues") {
        return {
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                captured.leagueInsert = payload;
                return {
                  data: { id: "league-1", name: payload.name },
                  error: null,
                };
              },
            }),
          }),
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: "league-1", name: "Weekend Warriors" },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: async () => {
              captured.leagueUpdate = payload;
              return { error: null };
            },
          }),
        };
      }
      return {
        insert: async (payload: Record<string, unknown>) => {
          captured.memberInsert = payload;
          return { error: memberInsertError };
        },
      };
    });
  });

  it("creates a league, stores only the invite hash, and adds the owner", async () => {
    const res = await createLeague(
      jsonRequest("http://localhost/api/leagues", { name: "Weekend Warriors" })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.league).toEqual({ id: "league-1", name: "Weekend Warriors" });
    expect(body.inviteToken).toMatch(/^[0-9a-f]{64}$/);
    expect(captured.leagueInsert?.invite_token_hash).toBe(
      hashOf(body.inviteToken)
    );
    expect(captured.leagueInsert?.invite_token_hash).not.toBe(body.inviteToken);
    expect(captured.memberInsert).toEqual({
      league_id: "league-1",
      user_id: "user-1",
      role: "owner",
    });
  });

  it("rejects empty and over-long league names", async () => {
    for (const name of ["", "   ", "x".repeat(61)]) {
      const res = await createLeague(
        jsonRequest("http://localhost/api/leagues", { name })
      );
      expect(res.status).toBe(400);
    }
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);
    const res = await createLeague(
      jsonRequest("http://localhost/api/leagues", { name: "Nope" })
    );
    expect(res.status).toBe(401);
  });

  it("joins with a valid token and is idempotent on re-join", async () => {
    const first = await joinLeague(
      jsonRequest("http://localhost/api/leagues/join", { token: "abc123" })
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ leagueId: "league-1" });

    memberInsertError = { code: "23505" };
    const second = await joinLeague(
      jsonRequest("http://localhost/api/leagues/join", { token: "abc123" })
    );
    expect(second.status).toBe(200);
  });

  it("returns 404 for an unknown invite token", async () => {
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "leagues"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }
        : { insert: async () => ({ error: null }) }
    );
    const res = await joinLeague(
      jsonRequest("http://localhost/api/leagues/join", { token: "revoked" })
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 when the join token is missing", async () => {
    const res = await joinLeague(
      jsonRequest("http://localhost/api/leagues/join", {})
    );
    expect(res.status).toBe(400);
  });

  it("rotating by the owner stores a new hash and returns the token once", async () => {
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "leagues"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "league-1", owner_id: "user-1" },
                  error: null,
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => ({
              eq: async () => {
                captured.leagueUpdate = payload;
                return { error: null };
              },
            }),
          }
        : {}
    );
    const res = await rotateInvite(
      new NextRequest("http://localhost/api/leagues/league-1/invite", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "league-1" }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.inviteToken).toMatch(/^[0-9a-f]{64}$/);
    expect(captured.leagueUpdate?.invite_token_hash).toBe(
      hashOf(body.inviteToken)
    );
  });

  it("returns 404 when a non-owner rotates the invite", async () => {
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "leagues"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "league-1", owner_id: "someone-else" },
                  error: null,
                }),
              }),
            }),
          }
        : {}
    );
    const res = await rotateInvite(
      new NextRequest("http://localhost/api/leagues/league-1/invite", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "league-1" }) }
    );
    expect(res.status).toBe(404);
  });
});
