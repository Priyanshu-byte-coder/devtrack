import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE } from "@/app/api/accounts/[githubLogin]/route";
import { authOptions } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  invalidateUserMetricsCache: vi.fn(),
  supabaseFrom: vi.fn(),
  deleteFn: vi.fn(),
  eqFn: vi.fn(),
  ilikeFn: vi.fn(),
  selectFn: vi.fn(),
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

vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: mocks.invalidateUserMetricsCache,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function createDeleteRequest(githubLogin = "secondary-dev"): [
  NextRequest,
  { params: Promise<{ githubLogin: string }> },
] {
  const req = new NextRequest(`http://localhost/api/accounts/${githubLogin}`, {
    method: "DELETE",
  });
  const context = {
    params: Promise.resolve({ githubLogin }),
  };
  return [req, context];
}

describe("DELETE /api/accounts/[githubLogin]", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-primary-123",
      githubLogin: "primary-user",
    });

    mocks.resolveAppUser.mockResolvedValue({
      id: "user-app-uuid-1",
      github_id: "gh-primary-123",
      github_login: "primary-user",
    });

    mocks.invalidateUserMetricsCache.mockResolvedValue(undefined);

    mocks.selectFn.mockResolvedValue({
      data: [{ github_login: "secondary-dev" }],
      error: null,
    });
    mocks.ilikeFn.mockReturnValue({
      select: mocks.selectFn,
    });
    mocks.eqFn.mockReturnValue({
      ilike: mocks.ilikeFn,
    });
    mocks.deleteFn.mockReturnValue({
      eq: mocks.eqFn,
    });
    mocks.supabaseFrom.mockReturnValue({
      delete: mocks.deleteFn,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Authentication and Authorization", () => {
    it("returns 401 Unauthorized when there is no session", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const [req, context] = createDeleteRequest("secondary-dev");
      const res = await DELETE(req, context);

      expect(res.status).toBe(401);
      expect(mocks.getServerSession).toHaveBeenCalledWith(authOptions);

      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session has no githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubLogin: "primary-user",
      });

      const [req, context] = createDeleteRequest("secondary-dev");
      const res = await DELETE(req, context);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when resolveAppUser returns null", async () => {
      mocks.resolveAppUser.mockResolvedValue(null);

      const [req, context] = createDeleteRequest("secondary-dev");
      const res = await DELETE(req, context);

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("gh-primary-123", "primary-user");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });
  });

  describe("Validation of githubLogin parameter", () => {
    it("returns 400 when githubLogin is empty or invalid format", async () => {
      const [req, context] = createDeleteRequest("-invalid-username");
      const res = await DELETE(req, context);

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Invalid githubLogin parameter" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 400 when githubLogin contains invalid special characters", async () => {
      const [req, context] = createDeleteRequest("user@name!");
      const res = await DELETE(req, context);

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Invalid githubLogin parameter" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 400 when attempting to remove the primary account", async () => {
      const [req, context] = createDeleteRequest("primary-user");
      const res = await DELETE(req, context);

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Cannot remove primary account" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 400 when attempting to remove the primary account with different casing", async () => {
      const [req, context] = createDeleteRequest("PRIMARY-USER");
      const res = await DELETE(req, context);

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Cannot remove primary account" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });
  });

  describe("Supabase failure handling", () => {
    it("returns 500 when Supabase delete returns an error", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.selectFn.mockResolvedValue({
        data: null,
        error: { message: "Database connection failed", code: "500" },
      });

      const [req, context] = createDeleteRequest("secondary-dev");
      const res = await DELETE(req, context);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Delete failed" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("user_github_accounts");
      expect(mocks.deleteFn).toHaveBeenCalled();
      expect(mocks.eqFn).toHaveBeenCalledWith("user_id", "user-app-uuid-1");
      expect(mocks.ilikeFn).toHaveBeenCalledWith("github_login", "secondary-dev");
      expect(mocks.selectFn).toHaveBeenCalledWith("github_login");
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "DELETE /api/accounts/link/:githubLogin error:",
        expect.objectContaining({ message: "Database connection failed" })
      );

      consoleErrorSpy.mockRestore();
    });
  });

  describe("Account not found", () => {
    it("returns 404 when no matching row was deleted", async () => {
      mocks.selectFn.mockResolvedValue({
        data: [],
        error: null,
      });

      const [req, context] = createDeleteRequest("unlinked-account");
      const res = await DELETE(req, context);

      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toEqual({ error: "Account not found" });
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });

    it("returns 404 when deletedRows is null", async () => {
      mocks.selectFn.mockResolvedValue({
        data: null,
        error: null,
      });

      const [req, context] = createDeleteRequest("unlinked-account");
      const res = await DELETE(req, context);

      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toEqual({ error: "Account not found" });
      expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
    });
  });

  describe("Successful account deletion", () => {
    it("successfully deletes the linked account and returns { success: true }", async () => {
      const [req, context] = createDeleteRequest("secondary-dev");
      const res = await DELETE(req, context);

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("gh-primary-123", "primary-user");
      expect(mocks.supabaseFrom).toHaveBeenCalledWith("user_github_accounts");
      expect(mocks.deleteFn).toHaveBeenCalled();
      expect(mocks.eqFn).toHaveBeenCalledWith("user_id", "user-app-uuid-1");
      expect(mocks.ilikeFn).toHaveBeenCalledWith("github_login", "secondary-dev");
      expect(mocks.selectFn).toHaveBeenCalledWith("github_login");
      expect(mocks.invalidateUserMetricsCache).toHaveBeenCalledTimes(1);
      expect(mocks.invalidateUserMetricsCache).toHaveBeenCalledWith("user-app-uuid-1");
    });
  });
});
