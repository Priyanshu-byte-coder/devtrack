import { afterEach, describe, expect, it, vi } from "vitest";
import * as route from "@/app/api/webhooks/dispatch/route";

describe("summary dispatch authentication", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not expose a GET handler", () => {
    expect("GET" in route).toBe(false);
  });

  it.each([undefined, "wrong"])(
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
