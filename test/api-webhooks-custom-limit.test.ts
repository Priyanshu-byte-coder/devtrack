import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({ githubId: "1", githubLogin: "alice" }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "user-1" }),
}));
vi.mock("@/lib/ssrf-protection", () => ({ isSafeUrl: async () => true }));
vi.mock("@/lib/webhooks", () => ({
  generateSecretKey: () => "secret",
  encryptSecretKey: () => ({ encrypted: "encrypted", iv: "iv" }),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: () => ({ insert: mocks.insert }) },
}));
import { POST } from "@/app/api/webhooks/custom/route";

function request() {
  return new NextRequest("http://localhost/api/webhooks/custom", {
    method: "POST",
    body: JSON.stringify({
      name: "Deploy",
      url: "https://example.com/hook",
      events: ["goal.completed"],
    }),
  });
}

describe("custom webhook limit response", () => {
  beforeEach(() => mocks.insert.mockReset());

  it("returns a client error when the database rejects the limit", async () => {
    mocks.insert.mockReturnValue({
      select: () => ({
        single: async () => ({
          data: null,
          error: { code: "P0001", message: "webhook_limit_reached" },
        }),
      }),
    });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Webhook limit reached. Maximum 5 webhooks per user.",
    });
  });

  it("returns the created webhook when the insert succeeds", async () => {
    mocks.insert.mockReturnValue({
      select: () => ({
        single: async () => ({
          data: { id: "hook-1" },
          error: null,
        }),
      }),
    });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      webhook: { id: "hook-1" },
      secretKey: "secret",
    });
  });
});
