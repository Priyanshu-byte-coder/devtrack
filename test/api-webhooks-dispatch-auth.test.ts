import { afterEach, describe, expect, it, vi } from "vitest";
import * as crypto from "@/lib/crypto";
import * as route from "@/app/api/webhooks/dispatch/route";

describe("summary dispatch authentication", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("does not expose a GET handler", () => {
    expect("GET" in route).toBe(false);
  });

  it("rejects requests when the dispatch secret is missing", async () => {
    vi.stubEnv("WEBHOOK_DISPATCH_SECRET", undefined);
    const response = await route.POST(
      new Request("http://localhost/api/webhooks/dispatch", {
        method: "POST",
        headers: { authorization: "Bearer undefined" },
      })
    );
    expect(response.status).toBe(401);
  });

  it("checks the full bearer header before validating the body", async () => {
    vi.stubEnv("WEBHOOK_DISPATCH_SECRET", "test-secret");
    const compare = vi.spyOn(crypto, "safeCompare");
    const response = await route.POST(
      new Request("http://localhost/api/webhooks/dispatch", {
        method: "POST",
        headers: { authorization: "Bearer test-secret" },
        body: "{}",
      })
    );
    expect(compare).toHaveBeenCalledWith("Bearer test-secret", "Bearer test-secret");
    expect(response.status).toBe(400);
  });

  it.each([undefined, "wrong", "test-secreX"])(
    "rejects an invalid secret %s",
    async (secret) => {
      vi.stubEnv("WEBHOOK_DISPATCH_SECRET", "test-secret");
      const response = await route.POST(
        new Request("http://localhost/api/webhooks/dispatch", {
          method: "POST",
          headers: secret ? { authorization: `Bearer ${secret}` } : {},
          body: JSON.stringify({ event: "daily.summary", userId: "user-1" }),
        })
      );
      expect(response.status).toBe(401);
    }
  );
});
