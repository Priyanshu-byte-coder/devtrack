import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as feedGET } from "@/app/api/calendar/[secret]/route";
import {
  GET as mgmtGET,
  POST as mgmtPOST,
  DELETE as mgmtDELETE,
} from "@/app/api/user/calendar-feed/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  generateSecretKey: vi.fn(),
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

vi.mock("@/lib/webhooks", () => ({
  generateSecretKey: mocks.generateSecretKey,
}));

const SECRET = "test-secret-abc";

function hashOf(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function feedRequest(secret: string) {
  return new NextRequest(`http://localhost/api/calendar/${secret}`);
}

function feedParams(secret: string) {
  return { params: Promise.resolve({ secret }) };
}

describe("GET /api/calendar/[secret]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a no-store 404 for an unknown or revoked secret", async () => {
    mocks.supabaseFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }));

    const res = await feedGET(
      feedRequest("revoked-secret"),
      feedParams("revoked-secret")
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("emits goal and milestone events, excluding completed rows", async () => {
    const goals = [
      {
        id: "goal-open",
        title: "Ship v2, beta",
        current: 1,
        target: 5,
        deadline: "2026-12-25T23:59:59.999Z",
        recurrence: "none",
        period_start: null,
      },
      {
        id: "goal-weekly",
        title: "Weekly commits",
        current: 0,
        target: 10,
        deadline: null,
        recurrence: "weekly",
        period_start: "2026-12-14T00:00:00.000Z",
      },
      {
        id: "goal-done",
        title: "Finished goal",
        current: 5,
        target: 5,
        deadline: "2026-12-20T00:00:00.000Z",
        recurrence: "none",
        period_start: null,
      },
    ];
    const milestones = [
      {
        id: "ms-open",
        title: "Launch; party",
        current_value: 1,
        target_value: 3,
        target_date: "2026-12-31",
      },
      {
        id: "ms-done",
        title: "Done milestone",
        current_value: 3,
        target_value: 3,
        target_date: "2026-12-30",
      },
    ];

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            eq: (_column: string, value: string) => ({
              maybeSingle: async () => ({
                data: value === hashOf(SECRET) ? { id: "user-1" } : null,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "goals") {
        return {
          select: () => ({
            eq: () => ({ limit: async () => ({ data: goals, error: null }) }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: milestones, error: null }),
          }),
        }),
      };
    });

    const res = await feedGET(feedRequest(SECRET), feedParams(SECRET));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("DTSTART:20261225T235959Z");
    expect(body).toContain("SUMMARY:Ship v2\\, beta");
    expect(body).toContain("DTSTART:20261214T000000Z");
    expect(body).toContain("RRULE:FREQ=WEEKLY");
    expect(body).toContain("DTSTART;VALUE=DATE:20261231");
    expect(body).toContain("SUMMARY:Launch\\; party");
    expect(body).not.toContain("Finished goal");
    expect(body).not.toContain("Done milestone");
    expect(body).toContain("\r\n");
  });
});

describe("/api/user/calendar-feed", () => {
  let updatePayload: Record<string, unknown> | null;

  beforeEach(() => {
    vi.clearAllMocks();
    updatePayload = null;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.generateSecretKey.mockReturnValue(SECRET);
    mocks.supabaseFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { calendar_feed_secret_hash: hashOf(SECRET) },
            error: null,
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: async () => {
          updatePayload = payload;
          return { error: null };
        },
      }),
    }));
  });

  it("GET reports an active feed", async () => {
    const res = await mgmtGET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: true });
  });

  it("POST stores only the hash and returns the secret once", async () => {
    const res = await mgmtPOST();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ secret: SECRET });
    expect(updatePayload).toEqual({
      calendar_feed_secret_hash: hashOf(SECRET),
    });
    expect(updatePayload?.calendar_feed_secret_hash).not.toBe(SECRET);
  });

  it("DELETE revokes by clearing the hash", async () => {
    const res = await mgmtDELETE();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(updatePayload).toEqual({ calendar_feed_secret_hash: null });
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);
    const res = await mgmtPOST();
    expect(res.status).toBe(401);
  });
});
