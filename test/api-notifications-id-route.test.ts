import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PATCH, DELETE } from "@/app/api/notifications/[id]/route";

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

describe("PATCH and DELETE /api/notifications/[id]", () => {
  const mockUser = {
    id: "user-uuid-1",
    github_id: "12345",
    github_login: "test-user",
  };

  const validSession = {
    user: { name: "Test User", email: "test@example.com" },
    githubId: "12345",
    githubLogin: "test-user",
  };

  const notificationId = "notif-abc-123";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("PATCH /api/notifications/[id]", () => {
    it("returns 401 when session is absent or null", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 when session has no githubId", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        user: { name: "No GitHub ID" },
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 when user cannot be resolved", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "User not found" });
      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "test-user");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 when notification fetch encounters a Supabase error", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "Database error fetching notification" },
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 404 when notification does not exist", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 404 when notification belongs to another user (ownership mismatch)", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: "other-user-uuid" },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 400 when request body contains malformed JSON", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: mockUser.id },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: "{ invalid json ...",
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: "Invalid request body" });
    });

    it("returns 400 when request body is JSON null", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: mockUser.id },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: "null",
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: "Invalid request body" });
    });

    it("returns 400 when read field is missing from body", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: mockUser.id },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: "Invalid request body" });
    });

    it("returns 400 when read field is not a boolean (e.g., string or number)", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: mockUser.id },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: "true" }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: "Invalid request body" });
    });

    it("returns 500 when Supabase update fails", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      const updateEqUser = vi.fn().mockResolvedValue({
        error: { message: "Database update failed" },
      });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateFn = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: notificationId, user_id: mockUser.id },
                  error: null,
                }),
              }),
            }),
          };
        })
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            update: updateFn,
          };
        });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({ error: "Failed to update notification" });
      expect(updateFn).toHaveBeenCalledWith({ read: true });
      expect(updateEqId).toHaveBeenCalledWith("id", notificationId);
      expect(updateEqUser).toHaveBeenCalledWith("user_id", mockUser.id);
    });

    it("returns 200 with { success: true } when PATCH successfully marks notification as read", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      const updateEqUser = vi.fn().mockResolvedValue({ error: null });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateFn = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: notificationId, user_id: mockUser.id },
                  error: null,
                }),
              }),
            }),
          };
        })
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            update: updateFn,
          };
        });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ success: true });
      expect(updateFn).toHaveBeenCalledWith({ read: true });
      expect(updateEqId).toHaveBeenCalledWith("id", notificationId);
      expect(updateEqUser).toHaveBeenCalledWith("user_id", mockUser.id);
    });

    it("returns 200 with { success: true } when PATCH successfully marks notification as unread (read: false)", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      const updateEqUser = vi.fn().mockResolvedValue({ error: null });
      const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
      const updateFn = vi.fn().mockReturnValue({ eq: updateEqId });

      mocks.supabaseFrom
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: notificationId, user_id: mockUser.id },
                  error: null,
                }),
              }),
            }),
          };
        })
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            update: updateFn,
          };
        });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: false }),
        }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await PATCH(req, { params });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ success: true });
      expect(updateFn).toHaveBeenCalledWith({ read: false });
      expect(updateEqId).toHaveBeenCalledWith("id", notificationId);
      expect(updateEqUser).toHaveBeenCalledWith("user_id", mockUser.id);
    });
  });

  describe("DELETE /api/notifications/[id]", () => {
    it("returns 401 when session is absent or null", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 401 when session has no githubId", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        user: { name: "No GitHub ID" },
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 when user cannot be resolved", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "User not found" });
      expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "test-user");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it("returns 404 when notification fetch encounters a Supabase error during DELETE", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "Database error fetching notification" },
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 404 when notification does not exist during DELETE", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 404 when notification belongs to another user during DELETE", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      mocks.supabaseFrom.mockImplementationOnce((table: string) => {
        expect(table).toBe("notifications");
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: notificationId, user_id: "another-user-uuid" },
                error: null,
              }),
            }),
          }),
        };
      });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "Notification not found" });
    });

    it("returns 500 when Supabase delete operation fails", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      const deleteEqUser = vi.fn().mockResolvedValue({
        error: { message: "Database deletion failed" },
      });
      const deleteEqId = vi.fn().mockReturnValue({ eq: deleteEqUser });
      const deleteFn = vi.fn().mockReturnValue({ eq: deleteEqId });

      mocks.supabaseFrom
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: notificationId, user_id: mockUser.id },
                  error: null,
                }),
              }),
            }),
          };
        })
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            delete: deleteFn,
          };
        });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({ error: "Failed to delete notification" });
      expect(deleteFn).toHaveBeenCalled();
      expect(deleteEqId).toHaveBeenCalledWith("id", notificationId);
      expect(deleteEqUser).toHaveBeenCalledWith("user_id", mockUser.id);
    });

    it("returns 200 with { success: true } when DELETE successfully deletes notification", async () => {
      mocks.getServerSession.mockResolvedValueOnce(validSession);
      mocks.resolveAppUser.mockResolvedValueOnce(mockUser);

      const deleteEqUser = vi.fn().mockResolvedValue({ error: null });
      const deleteEqId = vi.fn().mockReturnValue({ eq: deleteEqUser });
      const deleteFn = vi.fn().mockReturnValue({ eq: deleteEqId });

      mocks.supabaseFrom
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: notificationId, user_id: mockUser.id },
                  error: null,
                }),
              }),
            }),
          };
        })
        .mockImplementationOnce((table: string) => {
          expect(table).toBe("notifications");
          return {
            delete: deleteFn,
          };
        });

      const req = new NextRequest(
        `http://localhost/api/notifications/${notificationId}`,
        { method: "DELETE" }
      );

      const params = Promise.resolve({ id: notificationId });
      const res = await DELETE(req, { params });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ success: true });
      expect(deleteFn).toHaveBeenCalled();
      expect(deleteEqId).toHaveBeenCalledWith("id", notificationId);
      expect(deleteEqUser).toHaveBeenCalledWith("user_id", mockUser.id);
    });
  });
});
