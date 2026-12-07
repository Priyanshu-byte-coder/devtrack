import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/webhooks/custom/route";
import { PATCH } from "@/app/api/webhooks/custom/[id]/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  isSafeUrl: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ssrf-protection", () => ({ isSafeUrl: mocks.isSafeUrl }));
vi.mock("@/lib/webhooks", () => ({
  generateSecretKey: vi.fn(() => "whsec_test"),
  encryptSecretKey: vi.fn(() => ({ encrypted: "enc", iv: "iv" })),
}));

const context = { params: Promise.resolve({ id: "wh-1" }) };

function makeRequest(method: "POST" | "PATCH", body: unknown) {
  const path =
    method === "POST" ? "/api/webhooks/custom" : "/api/webhooks/custom/wh-1";
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({
    githubId: "gh-1",
    githubLogin: "octocat",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  mocks.isSafeUrl.mockResolvedValue(true);
  mocks.update.mockImplementation((values: Record<string, unknown>) => ({
    eq: () => ({
      eq: () => ({
        select: () => ({
          single: async () => ({
            data: { id: "wh-1", ...values },
            error: null,
          }),
        }),
      }),
    }),
  }));
  mocks.supabaseFrom.mockImplementation(() => ({
    select: () => ({
      eq: () => ({
        eq: () => ({
          single: async () => ({ data: { id: "wh-1" }, error: null }),
        }),
      }),
    }),
    update: mocks.update,
  }));
});

describe("PATCH /api/webhooks/custom/[id] input validation", () => {
  it.each([{ body: null }, { body: [] }, { body: "rename" }])(
    "returns 400 for a $body body instead of crashing",
    async ({ body }) => {
      const res = await PATCH(makeRequest("PATCH", body), context);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request body" });
      expect(mocks.update).not.toHaveBeenCalled();
    }
  );

  it("returns 400 for a non-string name instead of crashing", async () => {
    const res = await PATCH(makeRequest("PATCH", { name: 123 }), context);

    expect(res.status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects a name longer than the 100 characters POST allows", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { name: "a".repeat(101) }),
      context
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Webhook name must be 100 characters or fewer",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("strips HTML from a renamed webhook, as POST does", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { name: "<b>Deploy</b> alerts" }),
      context
    );

    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Deploy alerts" })
    );
  });

  it("returns 400 for a non-string url", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { url: ["https://example.com/hook"] }),
      context
    );

    expect(res.status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns 400 when is_enabled is not a boolean", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { is_enabled: "false" }),
      context
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "is_enabled must be a boolean",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("still applies a valid update", async () => {
    const res = await PATCH(
      makeRequest("PATCH", {
        name: "Deploy alerts",
        events: ["goal.completed"],
        is_enabled: false,
      }),
      context
    );

    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Deploy alerts",
        events: ["goal.completed"],
        is_enabled: false,
      })
    );
  });
});

describe("POST /api/webhooks/custom input validation", () => {
  it.each([{ body: null }, { body: [] }])(
    "returns 400 for a $body body instead of crashing",
    async ({ body }) => {
      const res = await POST(makeRequest("POST", body));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request body" });
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    }
  );

  it("returns 400 for a non-string url", async () => {
    const res = await POST(
      makeRequest("POST", {
        name: "Deploy alerts",
        url: ["https://example.com/hook"],
        events: ["goal.completed"],
      })
    );

    expect(res.status).toBe(400);
    expect(mocks.isSafeUrl).not.toHaveBeenCalled();
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });
});
