import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/webhooks/dispatch/metrics/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  dispatchToAllWebhooks: vi.fn(),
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

vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));

describe("/api/webhooks/dispatch/metrics", () => {
  const originalSecret = process.env.WEBHOOK_DISPATCH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WEBHOOK_DISPATCH_SECRET = "dispatch-secret-123";
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gho_token",
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.WEBHOOK_DISPATCH_SECRET;
    } else {
      process.env.WEBHOOK_DISPATCH_SECRET = originalSecret;
    }
    vi.restoreAllMocks();
  });

  describe("POST", () => {
    it("returns 401 when secret is unset or Authorization header mismatches", async () => {
      delete process.env.WEBHOOK_DISPATCH_SECRET;
      const noSecretRes = await POST(
        new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization: "Bearer dispatch-secret-123" },
          body: JSON.stringify({ userId: "user-1" }),
        })
      );
      expect(noSecretRes.status).toBe(401);

      process.env.WEBHOOK_DISPATCH_SECRET = "dispatch-secret-123";
      const badAuthRes = await POST(
        new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization: "Bearer wrong" },
          body: JSON.stringify({ userId: "user-1" }),
        })
      );
      expect(badAuthRes.status).toBe(401);
      expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
    });

    it("returns 400 when userId is missing", async () => {
      const res = await POST(
        new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization: "Bearer dispatch-secret-123" },
          body: JSON.stringify({ metrics: { commits: 5 } }),
        })
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Missing required field: userId",
      });
    });

    it("dispatches metrics.updated webhook and returns 200", async () => {
      const res = await POST(
        new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization: "Bearer dispatch-secret-123" },
          body: JSON.stringify({
            userId: "user-1",
            metrics: { commits: 10 },
          }),
        })
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        event: "metrics.updated",
      });
      expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledWith(
        "user-1",
        "metrics.updated",
        expect.objectContaining({
          timestamp: expect.any(String),
          metrics: { commits: 10 },
        })
      );
    });

    it("returns 500 when dispatchToAllWebhooks throws", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.dispatchToAllWebhooks.mockRejectedValueOnce(new Error("boom"));

      const res = await POST(
        new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization: "Bearer dispatch-secret-123" },
          body: JSON.stringify({ userId: "user-1" }),
        })
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to dispatch webhook",
      });
    });
  });

  describe("GET", () => {
    it("returns 401 when unauthenticated", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);

      const res = await GET(
        new Request("http://localhost/api/webhooks/dispatch/metrics")
      );

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    });

    it("returns 404 when user is not found", async () => {
      mocks.resolveAppUser.mockResolvedValueOnce(null);

      const res = await GET(
        new Request("http://localhost/api/webhooks/dispatch/metrics")
      );

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "User not found" });
    });

    it("returns 400 when metrics query param is invalid JSON", async () => {
      const res = await GET(
        new Request(
          "http://localhost/api/webhooks/dispatch/metrics?metrics=%7Bbad"
        )
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid metrics JSON" });
    });

    it("dispatches with parsed metrics and returns 200", async () => {
      const res = await GET(
        new Request(
          `http://localhost/api/webhooks/dispatch/metrics?metrics=${encodeURIComponent(
            JSON.stringify({ streak: 7 })
          )}`
        )
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        event: "metrics.updated",
      });
      expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledWith(
        "user-1",
        "metrics.updated",
        expect.objectContaining({
          timestamp: expect.any(String),
          metrics: { streak: 7 },
        })
      );
    });

    it("returns 500 when dispatchToAllWebhooks throws on GET", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.dispatchToAllWebhooks.mockRejectedValueOnce(new Error("boom"));

      const res = await GET(
        new Request("http://localhost/api/webhooks/dispatch/metrics")
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Failed to dispatch" });
    });
  });
});
