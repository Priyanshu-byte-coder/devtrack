import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockFrom,
  mockRevalidatePath,
  mockInvalidateUserMetricsCache,
  mockInvalidatePublicProfile,
  mockGetUpstashConfig,
  mockUpstashPipeline,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockInvalidateUserMetricsCache: vi.fn().mockResolvedValue(undefined),
  mockInvalidatePublicProfile: vi.fn(),
  mockGetUpstashConfig: vi.fn().mockReturnValue(null),
  mockUpstashPipeline: vi.fn(),
}));

vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mockFrom,
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: mockInvalidateUserMetricsCache,
}));

vi.mock("@/lib/public-profile-tags", () => ({
  invalidatePublicProfile: mockInvalidatePublicProfile,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mockGetUpstashConfig,
  upstashPipeline: mockUpstashPipeline,
}));

import {
  safeCompare,
  getExpectedSignature,
  verifyGitHubSignature,
} from "@/lib/crypto";
import { POST } from "@/app/api/webhooks/github/route";

describe("webhook signature verification", () => {
  describe("safeCompare", () => {
    it("returns true for identical strings", () => {
      expect(safeCompare("abc", "abc")).toBe(true);
    });

    it("returns false for different-length strings", () => {
      expect(safeCompare("abc", "abcd")).toBe(false);
    });

    it("returns false for same-length but different content", () => {
      expect(safeCompare("abc", "xyz")).toBe(false);
    });

    it("returns true for empty strings", () => {
      expect(safeCompare("", "")).toBe(true);
    });

    it("returns false for empty vs non-empty", () => {
      expect(safeCompare("", "x")).toBe(false);
    });

    it("handles long strings correctly", () => {
      const long1 = "a".repeat(1000);
      const long2 = "a".repeat(1000);
      expect(safeCompare(long1, long2)).toBe(true);
      expect(safeCompare(long1, "b" + "a".repeat(999))).toBe(false);
    });

    it("handles unicode characters correctly", () => {
      expect(safeCompare("héllo", "héllo")).toBe(true);
      expect(safeCompare("héllo", "héllö")).toBe(false);
    });

    it("returns false for single character difference", () => {
      expect(safeCompare("abc", "abd")).toBe(false);
    });

    it("handles special characters correctly", () => {
      expect(safeCompare("!@#$%^&*()", "!@#$%^&*()")).toBe(true);
      expect(safeCompare("!@#$%^&*()", "!@#$%^&*()+")).toBe(false);
    });

    it("handles whitespace correctly", () => {
      expect(safeCompare("hello world", "hello world")).toBe(true);
      expect(safeCompare("hello world", "hello  world")).toBe(false);
    });
  });

  describe("verifyGitHubSignature", () => {
    const secret = "test-webhook-secret";
    const body = '{"action":"push","repository":"test"}';

    it("returns true for valid signature matching computed HMAC", () => {
      const validSignature = getExpectedSignature(secret, body);
      expect(verifyGitHubSignature(body, validSignature, secret)).toBe(true);
    });

    it("returns false for invalid signature", () => {
      const invalidSignature =
        "sha256=0000000000000000000000000000000000000000000000000000000000000000";
      expect(verifyGitHubSignature(body, invalidSignature, secret)).toBe(false);
    });

    it("returns false for missing signature", () => {
      expect(verifyGitHubSignature(body, null, secret)).toBe(false);
    });

    it("returns false for empty string signature", () => {
      expect(verifyGitHubSignature(body, "", secret)).toBe(false);
    });

    it("returns false for signature without sha256= prefix", () => {
      const sigWithoutPrefix =
        "0000000000000000000000000000000000000000000000000000000000000000";
      expect(verifyGitHubSignature(body, sigWithoutPrefix, secret)).toBe(false);
    });

    it("returns false for signature with wrong sha256= prefix casing", () => {
      const sigWithUpperCase =
        "SHA256=0000000000000000000000000000000000000000000000000000000000000000";
      expect(verifyGitHubSignature(body, sigWithUpperCase, secret)).toBe(false);
    });

    it("returns false for tampered body", () => {
      const validSignature = getExpectedSignature(secret, body);
      expect(
        verifyGitHubSignature("tampered body", validSignature, secret)
      ).toBe(false);
    });

    it("returns false for wrong secret", () => {
      const signature = getExpectedSignature(secret, body);
      expect(verifyGitHubSignature(body, signature, "wrong-secret")).toBe(
        false
      );
    });

    it("handles empty body correctly", () => {
      const signature = getExpectedSignature(secret, "");
      expect(verifyGitHubSignature("", signature, secret)).toBe(true);
    });

    it("handles unicode body correctly", () => {
      const unicodeBody = '{"action":"push","repo":"test- héllo"}';
      const signature = getExpectedSignature(secret, unicodeBody);
      expect(verifyGitHubSignature(unicodeBody, signature, secret)).toBe(true);
    });
  });

  describe("getExpectedSignature", () => {
    it("produces consistent HMAC for same inputs", () => {
      const sig1 = getExpectedSignature("secret", "body");
      const sig2 = getExpectedSignature("secret", "body");
      expect(sig1).toBe(sig2);
    });

    it("starts with sha256= prefix", () => {
      const sig = getExpectedSignature("secret", "body");
      expect(sig.startsWith("sha256=")).toBe(true);
    });

    it("produces different signatures for different secrets", () => {
      const sig1 = getExpectedSignature("secret1", "body");
      const sig2 = getExpectedSignature("secret2", "body");
      expect(sig1).not.toBe(sig2);
    });

    it("produces different signatures for different bodies", () => {
      const sig1 = getExpectedSignature("secret", "body1");
      const sig2 = getExpectedSignature("secret", "body2");
      expect(sig1).not.toBe(sig2);
    });

    it("produces 64 character hex digest after prefix", () => {
      const sig = getExpectedSignature("secret", "body");
      const hexPart = sig.substring(7);
      expect(hexPart).toMatch(/^[a-f0-9]{64}$/);
    });
  });
});

function createSignedRequest(
  body: string,
  secret: string,
  options: {
    deliveryId?: string;
    event?: string;
    signature?: string | null;
  } = {}
) {
  const headers = new Headers();
  const signature =
    options.signature !== undefined
      ? options.signature
      : getExpectedSignature(secret, body);

  if (signature !== null) {
    headers.set("x-hub-signature-256", signature);
  }
  if (options.deliveryId !== undefined) {
    headers.set("x-github-delivery", options.deliveryId);
  }
  if (options.event !== undefined) {
    headers.set("x-github-event", options.event);
  }

  return new NextRequest("http://localhost:3000/api/webhooks/github", {
    method: "POST",
    headers,
    body,
  });
}

describe("POST /api/webhooks/github", () => {
  const originalSecret = process.env.GITHUB_WEBHOOK_SECRET;
  const secret = "test-webhook-secret";

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GITHUB_WEBHOOK_SECRET = secret;
    mockGetUpstashConfig.mockReturnValue(null);
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.GITHUB_WEBHOOK_SECRET;
    } else {
      process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
    }
  });

  describe("Redis-backed push redelivery", () => {
    const key = "webhook:github:delivery:abc123";
    const body = JSON.stringify({ sender: { login: "octocat" } });
    const redis = new Map<string, string>();
    const maybeSingle = vi.fn();

    function send(signature?: string, deliveryId = "abc123") {
      return POST(
        createSignedRequest(body, secret, {
          deliveryId,
          event: "push",
          signature,
        })
      );
    }

    beforeEach(() => {
      redis.clear();
      mockGetUpstashConfig.mockReturnValue({
        url: "https://redis.example",
        token: "test",
      });
      // Simulate expiry explicitly in the overlapping request test.
      mockUpstashPipeline.mockImplementation(async (commands: string[][]) =>
        commands.map(([op, id, value, condition, owner]) => {
          if (op === "EVAL") {
            if (redis.get(condition) !== owner) return { result: 0 };
            return { result: Number(redis.delete(condition)) };
          }
          if (op !== "SET") return { error: "Unsupported command" };
          if (condition === "NX" && redis.has(id)) return { result: null };
          redis.set(id, value);
          return { result: "OK" };
        })
      );
      maybeSingle.mockReset().mockResolvedValue({
        data: { id: "uuid-1", github_id: 101, github_login: "octocat" },
        error: null,
      });
      mockFrom.mockReturnValue({
        update: () => ({
          ilike: () => ({ select: () => ({ maybeSingle }) }),
        }),
      });
    });

    function expectOneRefresh() {
      expect(mockFrom.mock.calls).toEqual([["users"]]);
      expect(maybeSingle).toHaveBeenCalledTimes(1);
      expect(mockInvalidateUserMetricsCache).toHaveBeenCalledTimes(3);
      expect(mockInvalidatePublicProfile).toHaveBeenCalledTimes(1);
      expect(mockRevalidatePath).toHaveBeenCalledTimes(2);
    }

    const rejection = {
      data: null,
      error: { code: "23514", message: "Update failed" },
    };
    const uuid = expect.stringMatching(/^[a-f0-9-]{36}$/);
    const pipeline = [["SET", key, uuid, "NX", "EX", 300]];

    function expectRelease() {
      const token = mockUpstashPipeline.mock.calls[0][0][0][2];
      expect(token).toEqual(uuid);
      expect(mockUpstashPipeline).toHaveBeenNthCalledWith(2, [
        [
          "EVAL",
          expect.stringMatching(
            /^\s*if redis\.call\("GET", KEYS\[1\]\) == ARGV\[1\] then\s+return redis\.call\("DEL", KEYS\[1\]\)\s+end\s+return 0$/
          ),
          1,
          key,
          token,
        ],
      ]);
    }

    async function expectReplay(offset = 0) {
      const retry = await send();
      expect(retry.status).toBe(401);
      expect(await retry.json()).toEqual({ error: "Replay request detected" });
      const calls = mockUpstashPipeline.mock.calls.slice(offset);
      expect(calls).toEqual([[pipeline], [pipeline]]);
      expect(calls[0][0][0][2]).not.toBe(calls[1][0][0][2]);
    }

    it("A rejects a duplicate after a successful refresh", async () => {
      expect((await send()).status).toBe(200);
      expectOneRefresh();
      await expectReplay();
      expectOneRefresh();
    });

    it("B retries a rejected users update and protects the successful retry", async () => {
      // Only the first update fails. A second attempt would succeed.
      maybeSingle.mockResolvedValueOnce(rejection);
      const first = await send();
      expect(first.status).toBe(500);
      expect(await first.json()).toEqual({
        error: "Failed to trigger metric refresh",
      });
      expect(mockUpstashPipeline).toHaveBeenCalledBefore(mockFrom);
      expectRelease();
      expect(redis.has(key)).toBe(false);
      expect(mockFrom).toHaveBeenCalledTimes(1);
      expect(maybeSingle).toHaveBeenCalledTimes(1);
      expect(mockInvalidateUserMetricsCache).not.toHaveBeenCalled();
      expect(mockInvalidatePublicProfile).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
      expect((await send()).status).toBe(200);
      await expectReplay(2);
      expect(mockFrom.mock.calls).toEqual([["users"], ["users"]]);
      expect(maybeSingle).toHaveBeenCalledTimes(2);
      expect(mockInvalidateUserMetricsCache).toHaveBeenCalledTimes(3);
      expect(mockInvalidatePublicProfile).toHaveBeenCalledTimes(1);
      expect(mockRevalidatePath).toHaveBeenCalledTimes(2);
    });

    it("C prevents a second refresh when the caller loses the response", async () => {
      expect((await send()).status).toBe(200);
      expectOneRefresh();
      await expectReplay();
      expectOneRefresh();
    });

    it("D leaves the ID available after an invalid signature", async () => {
      const invalid = await send("sha256=" + "0".repeat(64));
      expect(invalid.status).toBe(401);
      expect(await invalid.json()).toEqual({ error: "Invalid signature" });
      expect(mockUpstashPipeline).not.toHaveBeenCalled();
      expect(redis.has(key)).toBe(false);
      expect(mockFrom).not.toHaveBeenCalled();
      expect((await send()).status).toBe(200);
      expect(redis.get(key)).toEqual(uuid);
      expectOneRefresh();
    });

    async function overlap(memory: boolean) {
      const id = memory ? "memory-overlap" : "abc123";
      if (memory) mockGetUpstashConfig.mockReturnValue(null);
      let rejectWrite!: (result: typeof rejection) => void;
      const pending = new Promise<typeof rejection>((resolve) => {
        rejectWrite = resolve;
      });
      let started!: () => void;
      const writing = new Promise<void>((resolve) => {
        started = resolve;
      });
      maybeSingle.mockImplementationOnce(() => {
        started();
        return pending;
      });
      const first = send(undefined, id);
      await writing;
      expect((await send(undefined, id)).status).toBe(401);
      const original = redis.get(key);
      const now = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(now + 300001);
      try {
        if (!memory) redis.delete(key); // Simulate expiry of the first SET.
        expect((await send(undefined, id)).status).toBe(200);
        const replacement = redis.get(key);
        rejectWrite(rejection);
        expect((await first).status).toBe(500);
        expect((await send(undefined, id)).status).toBe(401);
        expect(maybeSingle).toHaveBeenCalledTimes(2);
        expect(mockInvalidateUserMetricsCache).toHaveBeenCalledTimes(3);
        if (memory) {
          expect(mockUpstashPipeline).not.toHaveBeenCalled();
        } else {
          expect(replacement).toEqual(uuid);
          expect(replacement).not.toBe(original);
          expect(redis.get(key)).toBe(replacement);
          expect(mockUpstashPipeline).toHaveBeenNthCalledWith(4, [
            ["EVAL", expect.any(String), 1, key, original],
          ]);
        }
      } finally {
        clock.mockRestore();
      }
    }

    it("E preserves the new Redis owner when the expired request fails", async () => {
      await overlap(false);
    });

    it.each(["timeout", "unknown"])(
      "F retains ownership after %s",
      async (kind) => {
        if (kind === "timeout")
          maybeSingle.mockRejectedValueOnce(new Error("Timeout"));
        else
          maybeSingle.mockResolvedValueOnce({
            data: null,
            error: new Error("Update failed"),
          });
        expect((await send()).status).toBe(500);
        await expectReplay();
        expect(maybeSingle).toHaveBeenCalledTimes(1);
        expect(mockInvalidateUserMetricsCache).not.toHaveBeenCalled();
      }
    );

    it("G preserves the database response when cleanup fails", async () => {
      maybeSingle.mockImplementationOnce(async () => {
        mockUpstashPipeline.mockResolvedValueOnce([]);
        return rejection;
      });
      const response = await send();
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: "Failed to trigger metric refresh",
      });
      expectRelease();
      expect((await send()).status).toBe(401);
      expect(mockUpstashPipeline).toHaveBeenCalledTimes(3);
      expect(maybeSingle).toHaveBeenCalledTimes(1);
    });

    it("H releases a rejected in-memory write and retains its retry", async () => {
      mockGetUpstashConfig.mockReturnValue(null);
      maybeSingle.mockResolvedValueOnce(rejection);
      for (const status of [500, 200, 401]) {
        expect((await send(undefined, "memory-retry")).status).toBe(status);
      }
      expect(mockUpstashPipeline).not.toHaveBeenCalled();
      expect(maybeSingle).toHaveBeenCalledTimes(2);
      expect(mockInvalidateUserMetricsCache).toHaveBeenCalledTimes(3);
    });

    it("I preserves a replacement in-memory owner after expiry", async () => {
      await overlap(true);
    });

    it("J retries a rejected linked account owner update", async () => {
      const lookup = () => ({ maybeSingle });
      mockFrom.mockReturnValue({
        update: () => ({
          ilike: () => ({ select: lookup }),
          eq: () => ({ select: lookup }),
        }),
        select: () => ({ ilike: lookup }),
      });
      for (const result of [
        rejection,
        { data: { github_id: 101, github_login: "owner" }, error: null },
      ]) {
        maybeSingle
          .mockResolvedValueOnce({ data: null, error: null, count: 0 })
          .mockResolvedValueOnce({
            data: { user_id: "uuid-1", github_login: "octocat" },
            error: null,
          })
          .mockResolvedValueOnce(result);
      }
      expect((await send()).status).toBe(500);
      expectRelease();
      expect(mockInvalidateUserMetricsCache).not.toHaveBeenCalled();
      expect((await send()).status).toBe(200);
      await expectReplay(2);
      expect(maybeSingle).toHaveBeenCalledTimes(6);
      expect(mockInvalidatePublicProfile).toHaveBeenCalledTimes(2);
    });

    function arrangeLinkedFailure(
      primary: { count?: number | null },
      stage: "lookup" | "owner"
    ) {
      const lookup = () => ({ maybeSingle });
      const update = vi.fn(() => ({
        ilike: () => ({ select: lookup }),
        eq: () => ({ select: lookup }),
      }));
      mockFrom.mockReturnValue({ update, select: () => ({ ilike: lookup }) });
      maybeSingle.mockResolvedValueOnce({
        data: null,
        error: null,
        ...primary,
      });
      if (stage === "owner") {
        maybeSingle.mockResolvedValueOnce({
          data: { user_id: "uuid-1", github_login: "octocat" },
          error: null,
        });
      }
      maybeSingle.mockResolvedValueOnce(rejection);
      return update;
    }

    async function checkLinkedFailure(
      primary: { count?: number | null },
      stage: "lookup" | "owner",
      expected: "release" | "retain"
    ) {
      const update = arrangeLinkedFailure(primary, stage);
      const response = await send();
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: "Failed to trigger metric refresh",
      });
      expect(update).toHaveBeenNthCalledWith(
        1,
        { updated_at: expect.any(String) },
        { count: "exact" }
      );
      const attempts = stage === "lookup" ? 2 : 3;
      expect(maybeSingle).toHaveBeenCalledTimes(attempts);
      expect(mockInvalidateUserMetricsCache).not.toHaveBeenCalled();
      expect(mockInvalidatePublicProfile).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();

      if (expected === "release") {
        expectRelease();
        expect(redis.has(key)).toBe(false);
        expect((await send()).status).toBe(200);
        await expectReplay(2);
        expect(maybeSingle).toHaveBeenCalledTimes(attempts + 1);
        expect(mockInvalidateUserMetricsCache).toHaveBeenCalledTimes(3);
      } else {
        expect(redis.get(key)).toBe(mockUpstashPipeline.mock.calls[0][0][0][2]);
        await expectReplay();
        expect(maybeSingle).toHaveBeenCalledTimes(attempts);
      }
    }

    it("K releases after zero primary rows and a failed linked lookup", async () => {
      await checkLinkedFailure({ count: 0 }, "lookup", "release");
    });

    const uncertainCounts = [
      { label: "null", primary: { count: null } },
      { label: "missing", primary: {} },
      { label: "positive", primary: { count: 1 } },
      { label: "invalid", primary: { count: NaN } },
    ];
    it.each(uncertainCounts)(
      "L retains after a failed lookup with $label count",
      async ({ primary }) => {
        await checkLinkedFailure(primary, "lookup", "retain");
      }
    );

    it.each(uncertainCounts)(
      "M retains after a rejected owner update with $label count",
      async ({ primary }) => {
        await checkLinkedFailure(primary, "owner", "retain");
      }
    );

    it("N releases after zero primary rows and a rejected owner update", async () => {
      await checkLinkedFailure({ count: 0 }, "owner", "release");
    });
  });

  it("does not allow unauthenticated requests to poison the replay cache", async () => {
    const deliveryId = `delivery-poison-${Date.now()}`;
    const body = JSON.stringify({ sender: { login: "octocat" } });

    mockFrom.mockImplementation(() => ({
      update: () => ({
        ilike: () => ({
          select: () => ({
            maybeSingle: async () => ({
              data: {
                id: "uuid-primary-1",
                github_id: 101,
                github_login: "octocat",
              },
              error: null,
            }),
          }),
        }),
      }),
    }));

    const badReq = createSignedRequest(body, secret, {
      deliveryId,
      event: "push",
      signature: "sha256=" + "0".repeat(64),
    });
    const badRes = await POST(badReq);
    expect(badRes.status).toBe(401);

    // Genuine signed delivery with the same ID must still succeed.
    const goodReq = createSignedRequest(body, secret, {
      deliveryId,
      event: "push",
    });
    const goodRes = await POST(goodReq);
    expect(goodRes.status).toBe(200);

    // Replaying the signed delivery must be rejected.
    const replayReq = createSignedRequest(body, secret, {
      deliveryId,
      event: "push",
    });
    const replayRes = await POST(replayReq);
    expect(replayRes.status).toBe(401);
  });

  it("enforces distributed replay detection via Upstash Redis and falls back when Redis errors", async () => {
    const deliveryId = `delivery-redis-${Date.now()}`;
    const body = JSON.stringify({ repository: { full_name: "a/b" } });
    mockGetUpstashConfig.mockReturnValue({
      url: "https://redis.example",
      token: "token",
    });

    mockUpstashPipeline.mockResolvedValueOnce([{ result: "OK" }]);
    const first = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "ping" })
    );
    expect(first.status).toBe(200);
    expect(mockUpstashPipeline).toHaveBeenCalledWith([
      [
        "SET",
        `webhook:github:delivery:${deliveryId}`,
        expect.stringMatching(/^[a-f0-9-]{36}$/),
        "NX",
        "EX",
        300,
      ],
    ]);

    // Simulated duplicate on another serverless worker: SET NX returns null.
    mockUpstashPipeline.mockResolvedValueOnce([{ result: null }]);
    const replay = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "ping" })
    );
    expect(replay.status).toBe(401);

    // Redis outage falls back to in-memory replay tracking instead of failing closed.
    const fallbackId = `delivery-fallback-${Date.now()}`;
    mockUpstashPipeline.mockResolvedValue([]);
    const third = await POST(
      createSignedRequest(body, secret, {
        deliveryId: fallbackId,
        event: "ping",
      })
    );
    expect(third.status).toBe(200);
    const fourth = await POST(
      createSignedRequest(body, secret, {
        deliveryId: fallbackId,
        event: "ping",
      })
    );
    expect(fourth.status).toBe(401);
  });

  it("invalidates primary UUID, github_id, login caches and normalized public profile on primary push", async () => {
    const usersIlike = vi.fn().mockReturnValue({
      select: () => ({
        maybeSingle: async () => ({
          data: {
            id: "uuid-primary-1",
            github_id: 1001,
            github_login: "octocat",
          },
          error: null,
        }),
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "users") {
        return {
          update: () => ({
            ilike: usersIlike,
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const body = JSON.stringify({ sender: { login: "OctoCat" } });
    const res = await POST(
      createSignedRequest(body, secret, {
        deliveryId: `delivery-primary-${Date.now()}`,
        event: "push",
      })
    );

    expect(res.status).toBe(200);
    expect(usersIlike).toHaveBeenCalledWith("github_login", "OctoCat");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith(
      "uuid-primary-1"
    );
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("1001");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("octocat");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("OctoCat");
    expect(mockInvalidatePublicProfile).toHaveBeenCalledWith("octocat");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/u/octocat");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("resolves primary owner and invalidates both primary and linked caches on linked account push", async () => {
    const linkedIlike = vi.fn().mockReturnValue({
      maybeSingle: async () => ({
        data: {
          user_id: "uuid-owner-99",
          github_id: 2002,
          github_login: "alt-login",
        },
        error: null,
      }),
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "users") {
        return {
          update: () => ({
            ilike: () => ({
              select: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: {
                    github_id: 9009,
                    github_login: "PrimaryUser",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "user_github_accounts") {
        return {
          select: () => ({
            ilike: linkedIlike,
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const body = JSON.stringify({ sender: { login: "Alt-Login" } });
    const res = await POST(
      createSignedRequest(body, secret, {
        deliveryId: `delivery-linked-${Date.now()}`,
        event: "push",
      })
    );

    expect(res.status).toBe(200);
    expect(linkedIlike).toHaveBeenCalledWith("github_login", "Alt-Login");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith(
      "uuid-owner-99"
    );
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("2002");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("9009");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("alt-login");
    expect(mockInvalidateUserMetricsCache).toHaveBeenCalledWith("PrimaryUser");
    expect(mockInvalidatePublicProfile).toHaveBeenCalledWith("alt-login");
    expect(mockInvalidatePublicProfile).toHaveBeenCalledWith("primaryuser");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/u/alt-login");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/u/primaryuser");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/dashboard");
  });
});
