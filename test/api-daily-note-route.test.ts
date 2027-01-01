import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, POST } from "@/app/api/daily-note/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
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

function makeRequest(
  method: string,
  body?: unknown,
  url = "/api/daily-note"
): NextRequest {
  if (body !== undefined) {
    return new NextRequest(`http://localhost${url}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }
  return new NextRequest(`http://localhost${url}`, { method });
}

function mockAuth() {
  mocks.getServerSession.mockResolvedValue({
    githubId: "12345",
    githubLogin: "testuser",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });
}

/**
 * Mocks the two `daily_notes` selects (today, then yesterday) and records
 * the `date` value each query asked for, so tests can assert the route
 * queried the supplied local date rather than the server UTC date.
 */
function mockNotesQuery(
  queriedDates: string[],
  todayNote: string | null,
  yesterdayNote: string | null
) {
  let callCount = 0;
  const singleToday = vi.fn().mockResolvedValue({
    data: todayNote ? { note: todayNote } : null,
    error: null,
  });
  const singleYesterday = vi.fn().mockResolvedValue({
    data: yesterdayNote ? { note: yesterdayNote } : null,
    error: null,
  });

  mocks.supabaseFrom.mockImplementation(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn((_field: string, value: string) => {
          queriedDates.push(value);
          return {
            single: ++callCount === 1 ? singleToday : singleYesterday,
          };
        }),
      })),
    })),
  }));
}

describe("/api/daily-note route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/daily-note", () => {
    it("returns 401 Unauthorized when session is absent", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session is missing githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "Test User" },
        githubLogin: "testuser",
      });

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when resolveAppUser returns null", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue(null);

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 500 when Supabase query for today's note fails with a non-PGRST116 error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleMock = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "42P01", message: "relation does not exist" },
      });
      const eqDateMock = vi.fn().mockReturnValue({ single: singleMock });
      const eqUserMock = vi.fn().mockReturnValue({ eq: eqDateMock });
      const selectMock = vi.fn().mockReturnValue({ eq: eqUserMock });
      mocks.supabaseFrom.mockReturnValue({ select: selectMock });

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to fetch daily notes" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("daily_notes");
    });

    it("returns 500 when Supabase query for yesterday's note fails with a non-PGRST116 error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleToday = vi.fn().mockResolvedValue({
        data: { note: "Today note content" },
        error: null,
      });
      const singleYesterday = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "50000", message: "Database timeout" },
      });

      let callCount = 0;
      mocks.supabaseFrom.mockImplementation(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: ++callCount === 1 ? singleToday : singleYesterday,
            })),
          })),
        })),
      }));

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to fetch daily notes" });
    });

    it("successfully returns today and yesterday notes", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleToday = vi.fn().mockResolvedValue({
        data: { note: "Shipped the authentication bug fix" },
        error: null,
      });
      const singleYesterday = vi.fn().mockResolvedValue({
        data: { note: "Worked on unit tests" },
        error: null,
      });

      let callCount = 0;
      mocks.supabaseFrom.mockImplementation(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: ++callCount === 1 ? singleToday : singleYesterday,
            })),
          })),
        })),
      }));

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({
        date: new Date().toISOString().split("T")[0],
        todayNote: "Shipped the authentication bug fix",
        yesterdayNote: "Worked on unit tests",
      });
    });

    it("reads the supplied local date instead of the server UTC date", async () => {
      mockAuth();

      const queriedDates: string[] = [];
      mockNotesQuery(queriedDates, "Local today plan", "Local yesterday plan");

      const req = makeRequest(
        "GET",
        undefined,
        "/api/daily-note?date=2026-12-09"
      );
      const res = await GET(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({
        date: "2026-12-09",
        todayNote: "Local today plan",
        yesterdayNote: "Local yesterday plan",
      });
      // Yesterday is derived from the supplied local date, not from UTC.
      expect(queriedDates).toEqual(["2026-12-09", "2026-12-08"]);
    });

    it("derives yesterday across a month boundary from the supplied date", async () => {
      mockAuth();

      const queriedDates: string[] = [];
      mockNotesQuery(queriedDates, "First of the month", "Last of last month");

      const req = makeRequest(
        "GET",
        undefined,
        "/api/daily-note?date=2026-12-01"
      );
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect(queriedDates).toEqual(["2026-12-01", "2026-11-30"]);
    });

    it.each([
      ["2026-13-40", "a month of 13"],
      ["2026-02-30", "a non-existent calendar day"],
      ["not-a-date", "a non-date string"],
    ])("returns 400 when ?date is %s (%s)", async (date) => {
      mockAuth();

      const req = makeRequest("GET", undefined, `/api/daily-note?date=${date}`);
      const res = await GET(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({
        error: "Date must be a valid YYYY-MM-DD value",
      });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("falls back to the server UTC date when ?date is omitted", async () => {
      mockAuth();

      const queriedDates: string[] = [];
      mockNotesQuery(queriedDates, "UTC today", "UTC yesterday");

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(200);
      const utcToday = new Date().toISOString().split("T")[0];
      const utcYesterday = new Date(`${utcToday}T00:00:00Z`);
      utcYesterday.setUTCDate(utcYesterday.getUTCDate() - 1);
      const utcYesterdayStr = utcYesterday.toISOString().split("T")[0];

      const data = await res.json();
      expect(data).toEqual({
        date: utcToday,
        todayNote: "UTC today",
        yesterdayNote: "UTC yesterday",
      });
      expect(queriedDates).toEqual([utcToday, utcYesterdayStr]);
    });

    it("handles PGRST116 (row not found) by returning empty strings", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleMock = vi.fn().mockResolvedValue({
        data: null,
        error: {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
        },
      });

      mocks.supabaseFrom.mockImplementation(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: singleMock,
            })),
          })),
        })),
      }));

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({
        date: new Date().toISOString().split("T")[0],
        todayNote: "",
        yesterdayNote: "",
      });
    });

    it("returns 500 when an unexpected exception is thrown", async () => {
      mocks.getServerSession.mockRejectedValue(new Error("Unexpected crash"));

      const req = makeRequest("GET");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Something went wrong" });
    });
  });

  describe("POST /api/daily-note", () => {
    it("returns 401 Unauthorized when session is absent", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = makeRequest("POST", { note: "My daily note" });
      const res = await POST(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session is missing githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "No GitHub ID" },
        githubLogin: "testuser",
      });

      const req = makeRequest("POST", { note: "My daily note" });
      const res = await POST(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when resolveAppUser returns null", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue(null);

      const req = makeRequest("POST", { note: "My daily note" });
      const res = await POST(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when request body contains malformed JSON", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", "{invalid-json");
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Invalid request body" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it.each([
      ["null", null],
      ["a JSON primitive", 7],
      ["an array", []],
    ])("returns 400 when the request body is %s", async (_label, body) => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", body);
      const res = await POST(req);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request body" });
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when note is not a string", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", { note: 7 });
      const res = await POST(req);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Note must be a string" });
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when note field is missing or undefined", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", {});
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Note cannot be empty" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when note is an empty string or whitespace only", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", { note: "   \n\t  " });
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Note cannot be empty" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when note exceeds 280 characters", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const longNote = "a".repeat(281);
      const req = makeRequest("POST", { note: longNote });
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Maximum 280 characters allowed" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 500 when Supabase upsert returns an error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleMock = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Database write failure" },
      });
      const selectMock = vi.fn().mockReturnValue({ single: singleMock });
      const upsertMock = vi.fn().mockReturnValue({ select: selectMock });
      mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

      const req = makeRequest("POST", { note: "Valid daily note" });
      const res = await POST(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to save note" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("daily_notes");
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "user-123",
          note: "Valid daily note",
        }),
        { onConflict: "user_id,date" }
      );
    });

    it("successfully creates or updates a note and returns data", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const savedNote = {
        id: "note-1",
        user_id: "user-123",
        date: new Date().toISOString().split("T")[0],
        note: "Completed feature implementation and tests",
        created_at: "2026-11-29T21:30:00Z",
      };

      const singleMock = vi.fn().mockResolvedValue({
        data: savedNote,
        error: null,
      });
      const selectMock = vi.fn().mockReturnValue({ single: singleMock });
      const upsertMock = vi.fn().mockReturnValue({ select: selectMock });
      mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

      const req = makeRequest("POST", {
        note: "  Completed feature implementation and tests  ",
      });
      const res = await POST(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual(savedNote);

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("daily_notes");
      expect(upsertMock).toHaveBeenCalledWith(
        {
          user_id: "user-123",
          date: new Date().toISOString().split("T")[0],
          note: "Completed feature implementation and tests",
        },
        { onConflict: "user_id,date" }
      );
    });
    it("saves the note under the supplied local date", async () => {
      vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-09T01:00:00Z"));
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const savedNote = {
        id: "note-1",
        user_id: "user-123",
        date: "2026-12-09",
        note: "Local date note",
        created_at: "2026-12-09T01:30:00Z",
      };

      const singleMock = vi.fn().mockResolvedValue({
        data: savedNote,
        error: null,
      });
      const selectMock = vi.fn().mockReturnValue({ single: singleMock });
      const upsertMock = vi.fn().mockReturnValue({ select: selectMock });
      mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

      const req = makeRequest("POST", {
        note: "Local date note",
        date: "2026-12-09",
      });
      const res = await POST(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual(savedNote);

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("daily_notes");
      expect(upsertMock).toHaveBeenCalledWith(
        {
          user_id: "user-123",
          date: "2026-12-09",
          note: "Local date note",
        },
        { onConflict: "user_id,date" }
      );
    });

    it("returns 400 when the supplied date is invalid", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("POST", {
        note: "Valid daily note",
        date: "2026-13-40",
      });
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({
        error: "Date must be a valid YYYY-MM-DD value",
      });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });
  });

  it("rejects a write far outside the current date", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });
    mocks.supabaseFrom.mockClear();

    const res = await POST(
      makeRequest("POST", { note: "x", date: "0001-01-01" })
    );

    expect(res.status).toBe(400);
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  describe("DELETE /api/daily-note", () => {
    function mockDelete(error: { message: string } | null = null) {
      const byDate = vi.fn().mockResolvedValue({ error });
      const byUser = vi.fn().mockReturnValue({ eq: byDate });
      const remove = vi.fn().mockReturnValue({ eq: byUser });
      mocks.supabaseFrom.mockReturnValue({ delete: remove });
      return { remove, byUser, byDate };
    }

    it("clears only the signed-in user's note for the requested local date", async () => {
      mockAuth();
      const { remove, byUser, byDate } = mockDelete();
      const request = makeRequest(
        "DELETE",
        undefined,
        "/api/daily-note?date=2026-12-10"
      );

      const response = await DELETE(request);
      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(mocks.supabaseFrom).toHaveBeenCalledWith("daily_notes");
      expect(remove).toHaveBeenCalledOnce();
      expect(byUser).toHaveBeenCalledExactlyOnceWith("user_id", "user-123");
      expect(byDate).toHaveBeenCalledExactlyOnceWith("date", "2026-12-10");
    });

    it("uses the same UTC fallback as other clients of the daily-note route", async () => {
      mockAuth();
      const { byDate } = mockDelete();
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date("2026-12-09T23:55:00Z"));
        const response = await DELETE(makeRequest("DELETE"));
        expect(response.status).toBe(204);
        expect(byDate).toHaveBeenCalledWith("date", "2026-12-09");
      } finally {
        vi.useRealTimers();
      }
    });

    it("rejects an impossible date without deleting anything", async () => {
      mockAuth();
      const request = makeRequest(
        "DELETE",
        undefined,
        "/api/daily-note?date=2026-02-29"
      );
      expect((await DELETE(request)).status).toBe(400);
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("rejects an unauthenticated request before accessing the database", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      expect((await DELETE(makeRequest("DELETE"))).status).toBe(401);
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("reports a failed delete instead of returning success", async () => {
      mockAuth();
      mockDelete({ message: "Database unavailable" });

      expect((await DELETE(makeRequest("DELETE"))).status).toBe(500);
    });
  });
});
