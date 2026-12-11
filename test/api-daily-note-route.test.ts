import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/daily-note/route";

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

function makeRequest(method: string, body?: unknown): NextRequest {
  if (body !== undefined) {
    return new NextRequest("http://localhost/api/daily-note", {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }
  return new NextRequest("http://localhost/api/daily-note", { method });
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
        todayNote: "Shipped the authentication bug fix",
        yesterdayNote: "Worked on unit tests",
      });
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
  });
});
