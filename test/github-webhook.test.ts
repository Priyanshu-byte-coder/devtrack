import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockFrom,
  mockRevalidatePath,
  mockInvalidateUserMetricsCache,
  mockInvalidatePublicProfile,
  mockGetUpstashConfig,
  mockUpstashTryAcquireLock,
  mockUpstashReleaseLock,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockInvalidateUserMetricsCache: vi.fn().mockResolvedValue(undefined),
  mockInvalidatePublicProfile: vi.fn(),
  mockGetUpstashConfig: vi.fn().mockReturnValue(null),
  mockUpstashTryAcquireLock: vi.fn().mockResolvedValue(null),
  mockUpstashReleaseLock: vi.fn().mockResolvedValue(true),
}));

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
  upstashTryAcquireLock: mockUpstashTryAcquireLock,
  upstashReleaseLock: mockUpstashReleaseLock,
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
    mockUpstashTryAcquireLock.mockResolvedValue(null);
    mockUpstashReleaseLock.mockResolvedValue(true);
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.GITHUB_WEBHOOK_SECRET;
    } else {
      process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
    }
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

    mockUpstashTryAcquireLock.mockResolvedValueOnce(true);
    const first = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "ping" })
    );
    expect(first.status).toBe(200);
    expect(mockUpstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `webhook:github:delivery:${deliveryId}`,
        ttlSeconds: 300,
      })
    );
    expect(mockUpstashTryAcquireLock.mock.calls[0][0].value).toEqual(
      expect.any(String)
    );

    // A reservation already held by another worker is a replay.
    mockUpstashTryAcquireLock.mockResolvedValueOnce(false);
    const replay = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "ping" })
    );
    expect(replay.status).toBe(401);

    // Redis outage falls back to in-memory replay tracking.
    const fallbackId = `delivery-fallback-${Date.now()}`;
    mockUpstashTryAcquireLock.mockResolvedValue(null);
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

  it("releases its reservation after a confirmed database failure so GitHub can retry", async () => {
    const deliveryId = `delivery-retry-${Date.now()}`;
    const body = JSON.stringify({ sender: { login: "octocat" } });

    mockFrom
      .mockImplementationOnce(() => ({
        update: () => ({
          ilike: () => ({
            select: () => ({
              maybeSingle: async () => ({
                data: null,
                error: { code: "23505" },
              }),
            }),
          }),
        }),
      }))
      .mockImplementationOnce(() => ({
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

    const first = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "push" })
    );
    expect(first.status).toBe(500);

    const retry = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "push" })
    );
    expect(retry.status).toBe(200);
    expect(mockFrom).toHaveBeenCalledTimes(2);
  });

  it("releases a Redis reservation using the token acquired by the same request", async () => {
    const deliveryId = `delivery-redis-owner-${Date.now()}`;
    const body = JSON.stringify({ sender: { login: "octocat" } });
    mockGetUpstashConfig.mockReturnValue({
      url: "https://redis.example",
      token: "token",
    });
    mockUpstashTryAcquireLock.mockResolvedValue(true);

    mockFrom.mockImplementation(() => ({
      update: () => ({
        ilike: () => ({
          select: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: "23505" },
            }),
          }),
        }),
      }),
    }));

    const response = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "push" })
    );

    expect(response.status).toBe(500);

    const acquired = mockUpstashTryAcquireLock.mock.calls[0][0];
    expect(mockUpstashReleaseLock).toHaveBeenCalledWith({
      key: `webhook:github:delivery:${deliveryId}`,
      value: acquired.value,
    });
  });

  it.each(["08007", "40003", "08006"])(
    "retains its reservation when the database reports uncertain transaction outcome (%s)",
    async (code) => {
      const deliveryId = `delivery-uncertain-${code}-${Date.now()}`;
      const body = JSON.stringify({ sender: { login: "octocat" } });

      mockFrom.mockImplementation(() => ({
        update: () => ({
          ilike: () => ({
            select: () => ({
              maybeSingle: async () => ({
                data: null,
                error: { code },
              }),
            }),
          }),
        }),
      }));

      const first = await POST(
        createSignedRequest(body, secret, { deliveryId, event: "push" })
      );
      expect(first.status).toBe(500);

      const retry = await POST(
        createSignedRequest(body, secret, { deliveryId, event: "push" })
      );
      expect(retry.status).toBe(401);
      expect(mockFrom).toHaveBeenCalledTimes(1);
    }
  );

  it("retains its reservation after an ambiguous database failure", async () => {
    const deliveryId = `delivery-ambiguous-${Date.now()}`;
    const body = JSON.stringify({ sender: { login: "octocat" } });

    mockFrom.mockImplementation(() => ({
      update: () => ({
        ilike: () => ({
          select: () => ({
            maybeSingle: async () => {
              throw new Error("Network connection lost");
            },
          }),
        }),
      }),
    }));

    const first = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "push" })
    );
    expect(first.status).toBe(500);

    const retry = await POST(
      createSignedRequest(body, secret, { deliveryId, event: "push" })
    );
    expect(retry.status).toBe(401);
    expect(mockFrom).toHaveBeenCalledTimes(1);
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
