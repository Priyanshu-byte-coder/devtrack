import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH, DELETE } from "@/app/api/milestones/[id]/route";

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

function makeRequest(method: string, body?: unknown): Request {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  return new Request("http://localhost/api/milestones/ms-123", init);
}

function makeParams(id = "ms-123"): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

describe("/api/milestones/[id] route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("PATCH /api/milestones/[id]", () => {
    it("returns 401 Unauthorized when session is absent", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = makeRequest("PATCH", { currentValue: 5 });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session is missing githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "User No ID" },
        githubLogin: "testuser",
      });

      const req = makeRequest("PATCH", { currentValue: 5 });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 User not found when resolveAppUser returns null", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue(null);

      const req = makeRequest("PATCH", { currentValue: 5 });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data).toEqual({ error: "User not found" });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when request body contains invalid JSON", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("PATCH", "{not-valid-json");
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Invalid JSON" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when request body is not an object (e.g. null)", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("PATCH", "null");
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({ error: "Invalid request body" });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when currentValue is not a number", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("PATCH", { currentValue: "five" });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({
        error: "currentValue must be a non-negative integer",
      });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when currentValue is negative", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("PATCH", { currentValue: -1 });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({
        error: "currentValue must be a non-negative integer",
      });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when currentValue is not an integer", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const req = makeRequest("PATCH", { currentValue: 3.5 });
      const res = await PATCH(req, makeParams());

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data).toEqual({
        error: "currentValue must be a non-negative integer",
      });

      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 when milestone does not exist or does not belong to user", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const singleMock = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "PGRST116", message: "Not found" },
      });
      const eqUserMock = vi.fn().mockReturnValue({ single: singleMock });
      const eqIdMock = vi.fn().mockReturnValue({ eq: eqUserMock });
      const selectMock = vi.fn().mockReturnValue({ eq: eqIdMock });
      mocks.supabaseFrom.mockReturnValue({ select: selectMock });

      const req = makeRequest("PATCH", { currentValue: 5 });
      const res = await PATCH(req, makeParams("ms-not-found"));

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data).toEqual({ error: "Milestone not found" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("milestones");
      expect(selectMock).toHaveBeenCalledWith("target_value, category");
      expect(eqIdMock).toHaveBeenCalledWith("id", "ms-not-found");
      expect(eqUserMock).toHaveBeenCalledWith("user_id", "user-123");
    });

    it("returns 500 when Supabase update returns an error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      // Mock select existing milestone
      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "commits" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      // Mock update failing
      const updateSingleMock = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Database update error" },
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const req = makeRequest("PATCH", { currentValue: 5 });
      const res = await PATCH(req, makeParams("ms-123"));

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to update milestone" });

      expect(updateMock).toHaveBeenCalledWith({ current_value: 5 });
      expect(updateEqId).toHaveBeenCalledWith("id", "ms-123");
      expect(updateEqUser).toHaveBeenCalledWith("user_id", "user-123");
    });

    it("successfully updates milestone and caps currentValue at target_value", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      // Existing target_value is 10
      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "commits" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      // Attempting to set currentValue to 15 (should cap at 10)
      const updatedMilestone = {
        id: "ms-123",
        user_id: "user-123",
        target_value: 10,
        current_value: 10,
        title: "Reach 10 PRs",
      };
      const updateSingleMock = vi.fn().mockResolvedValue({
        data: updatedMilestone,
        error: null,
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const req = makeRequest("PATCH", { currentValue: 15 });
      const res = await PATCH(req, makeParams("ms-123"));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ milestone: updatedMilestone });

      expect(updateMock).toHaveBeenCalledWith({ current_value: 10 });
      expect(updateEqId).toHaveBeenCalledWith("id", "ms-123");
      expect(updateEqUser).toHaveBeenCalledWith("user_id", "user-123");
    });

    it("successfully updates milestone when currentValue is less than target_value", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "commits" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      const updatedMilestone = {
        id: "ms-123",
        user_id: "user-123",
        target_value: 10,
        current_value: 4,
        title: "Reach 10 PRs",
      };
      const updateSingleMock = vi.fn().mockResolvedValue({
        data: updatedMilestone,
        error: null,
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const req = makeRequest("PATCH", { currentValue: 4 });
      const res = await PATCH(req, makeParams("ms-123"));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ milestone: updatedMilestone });

      expect(updateMock).toHaveBeenCalledWith({ current_value: 4 });
    });

    it("returns 400 when request body has no supported fields", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const res = await PATCH(makeRequest("PATCH", {}), makeParams());

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "currentValue or autoSync is required",
      });
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 400 when autoSync is present but not a boolean", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const res = await PATCH(
        makeRequest("PATCH", { autoSync: "true" }),
        makeParams()
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "autoSync must be a boolean" });
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("updates auto_sync for a non-custom milestone without changing current_value", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "commits" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      const updatedMilestone = { id: "ms-123", auto_sync: true };
      const updateSingleMock = vi.fn().mockResolvedValue({
        data: updatedMilestone,
        error: null,
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });
      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const res = await PATCH(
        makeRequest("PATCH", { autoSync: true }),
        makeParams("ms-123")
      );

      expect(res.status).toBe(200);
      expect(updateMock).toHaveBeenCalledWith({ auto_sync: true });
      expect(updateEqId).toHaveBeenCalledWith("id", "ms-123");
      expect(updateEqUser).toHaveBeenCalledWith("user_id", "user-123");
    });

    it("forces auto_sync false for custom milestones", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "custom" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      const updateSingleMock = vi.fn().mockResolvedValue({
        data: { id: "ms-123", auto_sync: false },
        error: null,
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });
      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const res = await PATCH(
        makeRequest("PATCH", { autoSync: true }),
        makeParams("ms-123")
      );

      expect(res.status).toBe(200);
      expect(updateMock).toHaveBeenCalledWith({ auto_sync: false });
    });

    it("updates current_value and auto_sync together while clamping current_value", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const selectSingleMock = vi.fn().mockResolvedValue({
        data: { target_value: 10, category: "projects" },
        error: null,
      });
      const selectEqUser = vi
        .fn()
        .mockReturnValue({ single: selectSingleMock });
      const selectEqId = vi.fn().mockReturnValue({ eq: selectEqUser });
      const selectMock = vi.fn().mockReturnValue({ eq: selectEqId });

      const updateSingleMock = vi.fn().mockResolvedValue({
        data: { id: "ms-123", current_value: 10, auto_sync: true },
        error: null,
      });
      const updateSelectMock = vi
        .fn()
        .mockReturnValue({ single: updateSingleMock });
      const updateEqUser = vi
        .fn()
        .mockReturnValue({ select: updateSelectMock });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateMock = vi.fn().mockReturnValue({ eq: updateEqId });
      mocks.supabaseFrom.mockReturnValue({
        select: selectMock,
        update: updateMock,
      });

      const res = await PATCH(
        makeRequest("PATCH", { currentValue: 15, autoSync: true }),
        makeParams("ms-123")
      );

      expect(res.status).toBe(200);
      expect(updateMock).toHaveBeenCalledWith({
        current_value: 10,
        auto_sync: true,
      });
    });
  });

  describe("DELETE /api/milestones/[id]", () => {
    it("returns 401 Unauthorized when session is absent", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = makeRequest("DELETE");
      const res = await DELETE(req, makeParams());

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 Unauthorized when session is missing githubId", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "User No ID" },
        githubLogin: "testuser",
      });

      const req = makeRequest("DELETE");
      const res = await DELETE(req, makeParams());

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data).toEqual({ error: "Unauthorized" });

      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 User not found when resolveAppUser returns null", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue(null);

      const req = makeRequest("DELETE");
      const res = await DELETE(req, makeParams());

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data).toEqual({ error: "User not found" });

      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 500 when Supabase delete returns an error", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const eqUserMock = vi.fn().mockResolvedValue({
        error: { message: "Supabase delete failure" },
      });
      const eqIdMock = vi.fn().mockReturnValue({ eq: eqUserMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqIdMock });
      mocks.supabaseFrom.mockReturnValue({ delete: deleteMock });

      const req = makeRequest("DELETE");
      const res = await DELETE(req, makeParams("ms-123"));

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data).toEqual({ error: "Failed to delete milestone" });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("milestones");
      expect(deleteMock).toHaveBeenCalled();
      expect(eqIdMock).toHaveBeenCalledWith("id", "ms-123");
      expect(eqUserMock).toHaveBeenCalledWith("user_id", "user-123");
    });

    it("successfully deletes milestone and returns { success: true }", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "12345",
        githubLogin: "testuser",
      });
      mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

      const eqUserMock = vi.fn().mockResolvedValue({
        error: null,
      });
      const eqIdMock = vi.fn().mockReturnValue({ eq: eqUserMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqIdMock });
      mocks.supabaseFrom.mockReturnValue({ delete: deleteMock });

      const req = makeRequest("DELETE");
      const res = await DELETE(req, makeParams("ms-123"));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({ success: true });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("milestones");
      expect(deleteMock).toHaveBeenCalled();
      expect(eqIdMock).toHaveBeenCalledWith("id", "ms-123");
      expect(eqUserMock).toHaveBeenCalledWith("user_id", "user-123");
    });
  });
});
