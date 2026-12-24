import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crypto from "@/lib/crypto";
import * as route from "@/app/api/webhooks/dispatch/metrics/route";
import { POST } from "@/app/api/webhooks/dispatch/metrics/route";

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
    it.each(["Bearer dispatch-secret-124", "Basic dispatch-secret-123"])(
      "rejects %s using the shared comparator before reading the body",
      async (authorization) => {
        const compare = vi.spyOn(crypto, "safeCompare");
        const request = new Request("http://localhost/api/webhooks/dispatch/metrics", {
          method: "POST",
          headers: { authorization },
          body: JSON.stringify({ userId: "user-1" }),
        });

        const response = await POST(request);
        expect(compare).toHaveBeenCalledWith(authorization, "Bearer dispatch-secret-123");
        expect(response.status).toBe(401);
        expect(request.bodyUsed).toBe(false);
        expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
      }
    );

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
    it("is not exported, so a cross-site link cannot dispatch webhooks", () => {
      expect("GET" in route).toBe(false);
    });
  });
});
