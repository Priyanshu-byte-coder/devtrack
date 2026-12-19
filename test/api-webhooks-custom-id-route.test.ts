import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  single: vi.fn(),
  deliveries: vi.fn(),
  deleteResult: vi.fn(),
  isSafeUrl: vi.fn(),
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

vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: mocks.isSafeUrl,
}));

import { GET, PATCH, DELETE } from "@/app/api/webhooks/custom/[id]/route";

const webhook = {
  id: "webhook-1",
  name: "Test webhook",
  url: "https://example.com/webhook",
  events: ["goal.completed"],
  is_enabled: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const recentDeliveries = [
  {
    id: "delivery-1",
    event: "goal.completed",
    status_code: 200,
    success: true,
    error_message: null,
    delivered_at: "2026-01-01T00:00:00Z",
  },
];

const context = {
  params: Promise.resolve({ id: "webhook-1" }),
};

function makeRequest(method: "GET" | "PATCH" | "DELETE", body?: string) {
  return new NextRequest("http://localhost/api/webhooks/custom/webhook-1", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body } : {}),
  });
}

function configureSupabase() {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    const chain = {
      select: vi.fn(() => chain),
      update: vi.fn(() => chain),
      delete: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: vi.fn(() => mocks.deliveries()),
      single: vi.fn(() => mocks.single()),
      then: (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown
      ) => Promise.resolve(mocks.deleteResult()).then(resolve, reject),
    };

    return chain;
  });
}

describe("/api/webhooks/custom/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });

    mocks.resolveAppUser.mockResolvedValue({
      id: "user-1",
    });

    mocks.single.mockResolvedValue({
      data: webhook,
      error: null,
    });

    mocks.deliveries.mockResolvedValue({
      data: recentDeliveries,
      error: null,
    });

    mocks.deleteResult.mockReturnValue({
      error: null,
    });

    mocks.isSafeUrl.mockResolvedValue(true);

    configureSupabase();
  });

  describe("GET", () => {
    it("returns 401 when there is no session", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const res = await GET(makeRequest("GET"), context);

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: "Unauthorized",
      });
    });

    it("returns the webhook and recent deliveries", async () => {
      const res = await GET(makeRequest("GET"), context);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.webhook).toEqual(webhook);
      expect(body.recentDeliveries).toEqual(recentDeliveries);
      expect(mocks.supabaseFrom).toHaveBeenCalledWith("webhook_configs");
      expect(mocks.supabaseFrom).toHaveBeenCalledWith("webhook_deliveries");
    });

    it("returns 404 when the webhook does not exist", async () => {
      mocks.single.mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      });

      const res = await GET(makeRequest("GET"), context);

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: "Webhook not found",
      });
    });
  });

  describe("PATCH", () => {
    it("returns 401 when there is no session", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const res = await PATCH(
        makeRequest("PATCH", JSON.stringify({ name: "Updated" })),
        context
      );

      expect(res.status).toBe(401);
    });

    it("returns 400 for malformed JSON", async () => {
      const res = await PATCH(makeRequest("PATCH", "{invalid json"), context);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Invalid JSON",
      });
    });

    it("returns 400 when the webhook name is empty", async () => {
      const res = await PATCH(
        makeRequest("PATCH", JSON.stringify({ name: "   " })),
        context
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Name cannot be empty",
      });
    });

    it("returns 400 when the events contain an invalid value", async () => {
      const res = await PATCH(
        makeRequest("PATCH", JSON.stringify({ events: ["invalid.event"] })),
        context
      );

      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("Invalid events");
    });

    it("returns 500 when the Supabase update fails", async () => {
      mocks.single
        .mockResolvedValueOnce({
          data: { id: "webhook-1" },
          error: null,
        })
        .mockResolvedValueOnce({
          data: null,
          error: { message: "Database error" },
        });

      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const res = await PATCH(
        makeRequest("PATCH", JSON.stringify({ name: "Updated webhook" })),
        context
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to update webhook",
      });

      consoleError.mockRestore();
    });

    it("updates the webhook and returns the updated record", async () => {
      const updatedWebhook = {
        ...webhook,
        name: "Updated webhook",
      };

      mocks.single
        .mockResolvedValueOnce({
          data: { id: "webhook-1" },
          error: null,
        })
        .mockResolvedValueOnce({
          data: updatedWebhook,
          error: null,
        });

      const res = await PATCH(
        makeRequest("PATCH", JSON.stringify({ name: "Updated webhook" })),
        context
      );

      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.webhook).toEqual(updatedWebhook);
    });
  });

  describe("DELETE", () => {
    it("returns 401 when there is no session", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const res = await DELETE(makeRequest("DELETE"), context);

      expect(res.status).toBe(401);
    });

    it("returns 500 when the Supabase delete fails", async () => {
      mocks.deleteResult.mockReturnValue({
        error: { message: "Database error" },
      });

      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const res = await DELETE(makeRequest("DELETE"), context);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to delete webhook",
      });

      consoleError.mockRestore();
    });

    it("deletes the webhook successfully", async () => {
      const res = await DELETE(makeRequest("DELETE"), context);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
      });

      expect(mocks.supabaseFrom).toHaveBeenCalledWith("webhook_configs");
    });
  });
});
