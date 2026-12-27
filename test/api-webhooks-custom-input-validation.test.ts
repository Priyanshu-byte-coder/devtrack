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

  const baseBody = {
    name: "Deploy alerts",
    url: "https://example.com/hook",
    events: ["goal.completed"],
  };

  const mockPostInsert = () => {
    const insert = vi.fn((values: Record<string, unknown>) => ({
      select: () => ({
        single: async () => ({
          data: { id: "wh-1", ...values },
          error: null,
        }),
      }),
    }));
    mocks.supabaseFrom.mockImplementation(() => ({
      select: () => ({
        eq: async () => ({ data: [], error: null }),
      }),
      insert,
    }));
    return insert;
  };

  it.each([
    {
      label: "CRLF header injection",
      content_type: "application/json\r\nX-Injected: 1",
    },
    { label: "trailing CRLF", content_type: "application/json\r\n" },
    {
      label: "LF header injection",
      content_type: "application/json\nX-Injected: 1",
    },
    { label: "unsupported MIME type", content_type: "text/xml" },
    { label: "number", content_type: 123 },
    { label: "boolean", content_type: true },
    { label: "object", content_type: { type: "application/json" } },
    { label: "array", content_type: ["application/json"] },
    { label: "empty string", content_type: "" },
    { label: "whitespace string", content_type: "   " },
  ])(
    "returns 400 without touching Supabase for invalid content_type ($label)",
    async ({ content_type }) => {
      const res = await POST(
        makeRequest("POST", { ...baseBody, content_type })
      );

      expect(res.status).toBe(400);
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    }
  );

  it.each(["application/json", "application/x-www-form-urlencoded"])(
    "accepts supported content_type %s",
    async (content_type) => {
      const insert = mockPostInsert();

      const res = await POST(
        makeRequest("POST", { ...baseBody, content_type })
      );

      expect(res.status).toBe(200);
      expect(insert).toHaveBeenCalledWith(
        expect.objectContaining({ content_type })
      );
    }
  );

  it("defaults omitted content_type to application/json", async () => {
    const insert = mockPostInsert();

    const res = await POST(makeRequest("POST", baseBody));

    expect(res.status).toBe(200);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ content_type: "application/json" })
    );
  });

  it("defaults null content_type to application/json", async () => {
    const insert = mockPostInsert();

    const res = await POST(
      makeRequest("POST", { ...baseBody, content_type: null })
    );

    expect(res.status).toBe(200);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ content_type: "application/json" })
    );
  });
});
