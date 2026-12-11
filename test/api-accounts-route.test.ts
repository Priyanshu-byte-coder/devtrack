import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/accounts/route";
import { authOptions } from "@/lib/auth";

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
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function callGetHandler(_request?: NextRequest) {
  return (GET as unknown as (req?: NextRequest) => ReturnType<typeof GET>)(
    _request
  );
}

describe("GET /api/accounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Authentication", () => {
    it("returns 401 Unauthorized when session is null", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.getServerSession).toHaveBeenCalledWith(authOptions);
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session has no githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "Test User" },
        githubLogin: "testuser",
      });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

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

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });
  });

  describe("Supabase Failures", () => {
    it("returns empty accounts list when error code is 42P01 (relation does not exist)", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });

      const mockOrder = vi.fn().mockResolvedValue({
        data: null,
        error: {
          code: "42P01",
          message: 'relation "user_github_accounts" does not exist',
        },
      });
      const mockEq = vi.fn().mockReturnValue({ order: mockOrder });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
      mocks.supabaseFrom.mockReturnValue({ select: mockSelect });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ accounts: [] });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("user_github_accounts");
      expect(mockSelect).toHaveBeenCalledWith(
        "id, github_id, github_login, added_at"
      );
      expect(mockEq).toHaveBeenCalledWith("user_id", "user-uuid-1");
      expect(mockOrder).toHaveBeenCalledWith("added_at", { ascending: true });
    });

    it("returns 500 when Supabase query returns a generic database error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });

      const mockOrder = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "50000", message: "Database connection failed" },
      });
      const mockEq = vi.fn().mockReturnValue({ order: mockOrder });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
      mocks.supabaseFrom.mockReturnValue({ select: mockSelect });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to fetch accounts" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("user_github_accounts");
    });
  });

  describe("Successful Account Retrieval", () => {
    it("returns linked accounts mapped with camelCase keys when rows exist", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "primaryuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });

      const mockAccounts = [
        {
          id: "row-1",
          github_id: "67890",
          github_login: "secondaccount",
          added_at: "2026-01-15T10:00:00Z",
        },
        {
          id: "row-2",
          github_id: "11223",
          github_login: "thirdaccount",
          added_at: "2026-02-20T15:30:00Z",
        },
      ];

      const mockOrder = vi.fn().mockResolvedValue({
        data: mockAccounts,
        error: null,
      });
      const mockEq = vi.fn().mockReturnValue({ order: mockOrder });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
      mocks.supabaseFrom.mockReturnValue({ select: mockSelect });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({
        accounts: [
          {
            id: "row-1",
            githubId: "67890",
            githubLogin: "secondaccount",
            addedAt: "2026-01-15T10:00:00Z",
          },
          {
            id: "row-2",
            githubId: "11223",
            githubLogin: "thirdaccount",
            addedAt: "2026-02-20T15:30:00Z",
          },
        ],
      });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("user_github_accounts");
      expect(mockSelect).toHaveBeenCalledWith(
        "id, github_id, github_login, added_at"
      );
      expect(mockEq).toHaveBeenCalledWith("user_id", "user-uuid-1");
      expect(mockOrder).toHaveBeenCalledWith("added_at", { ascending: true });
    });

    it("returns empty accounts list when Supabase returns an empty array", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "primaryuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });

      const mockOrder = vi.fn().mockResolvedValue({
        data: [],
        error: null,
      });
      const mockEq = vi.fn().mockReturnValue({ order: mockOrder });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
      mocks.supabaseFrom.mockReturnValue({ select: mockSelect });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ accounts: [] });
    });

    it("returns empty accounts list when Supabase returns null data without error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "primaryuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });

      const mockOrder = vi.fn().mockResolvedValue({
        data: null,
        error: null,
      });
      const mockEq = vi.fn().mockReturnValue({ order: mockOrder });
      const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
      mocks.supabaseFrom.mockReturnValue({ select: mockSelect });

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ accounts: [] });
    });
  });

  describe("Unexpected Exceptions", () => {
    it("catches unhandled exceptions and returns 500 Internal server error", async () => {
      mocks.getServerSession.mockRejectedValue(new Error("Unexpected crash"));

      const req = new NextRequest("http://localhost/api/accounts");
      const res = await callGetHandler(req);

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Internal server error" });
    });
  });
});
