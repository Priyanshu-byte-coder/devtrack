import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/webhooks/custom/[id]/rotate-secret/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  generateSecretKey: vi.fn(),
  encryptSecretKey: vi.fn(),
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

vi.mock("@/lib/webhooks", () => ({
  generateSecretKey: mocks.generateSecretKey,
  encryptSecretKey: mocks.encryptSecretKey,
}));

function makeRequest(id = "wh-1") {
  return new NextRequest(
    `http://localhost/api/webhooks/custom/${id}/rotate-secret`,
    { method: "POST" }
  );
}

describe("POST /api/webhooks/custom/[id]/rotate-secret", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.generateSecretKey.mockReturnValue("whsec_new_secret");
    mocks.encryptSecretKey.mockReturnValue({
      encrypted: "enc_payload",
      iv: "iv_123",
    });

    mocks.supabaseFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: "wh-1" },
              error: null,
            }),
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: "wh-1", name: "Deploy Hook" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await POST(makeRequest(), {
      params: Promise.resolve({ id: "wh-1" }),
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 404 when user is not found", async () => {
    mocks.resolveAppUser.mockResolvedValueOnce(null);

    const res = await POST(makeRequest(), {
      params: Promise.resolve({ id: "wh-1" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "User not found" });
  });

  it("returns 404 when webhook is not found or not owned by user", async () => {
    mocks.supabaseFrom.mockImplementationOnce(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    }));

    const res = await POST(makeRequest("wh-missing"), {
      params: Promise.resolve({ id: "wh-missing" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Webhook not found" });
    expect(mocks.generateSecretKey).not.toHaveBeenCalled();
  });

  it("returns 500 when updating secret fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.supabaseFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: "wh-1" },
              error: null,
            }),
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "DB write failed" },
              }),
            }),
          }),
        }),
      }),
    }));

    const res = await POST(makeRequest(), {
      params: Promise.resolve({ id: "wh-1" }),
    });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to rotate secret key" });
  });

  it("rotates secret key, encrypts it, and returns 200 with new secretKey", async () => {
    const res = await POST(makeRequest(), {
      params: Promise.resolve({ id: "wh-1" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      webhook: { id: "wh-1", name: "Deploy Hook" },
      secretKey: "whsec_new_secret",
      message:
        "Secret key rotated. Store this new key securely. It will not be shown again.",
    });
    expect(mocks.generateSecretKey).toHaveBeenCalledTimes(1);
    expect(mocks.encryptSecretKey).toHaveBeenCalledWith("whsec_new_secret");
  });
});
