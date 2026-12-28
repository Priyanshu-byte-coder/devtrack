import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  encryptToken: vi.fn(),
  decryptToken: vi.fn(),
  externalFetch: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/crypto", () => ({
  encryptToken: mocks.encryptToken,
  decryptToken: mocks.decryptToken,
}));

vi.stubGlobal("fetch", mocks.externalFetch);

function authed() {
  mocks.getServerSession.mockResolvedValue({
    githubId: "gh-1",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
}

function post(body: unknown) {
  return new NextRequest(
    "http://localhost/api/integrations/gitlab/credentials",
    { method: "POST", body: JSON.stringify(body) }
  );
}

describe("GitLab credentials (#5148)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authed();
    mocks.encryptToken.mockReturnValue({ encrypted: "cipher", iv: "iv-hex" });
  });

  it("validates the token with GitLab and stores it encrypted", async () => {
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ username: "alice-gl" }),
    });
    const upsert = vi.fn().mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({ upsert });

    const { POST } =
      await import("@/app/api/integrations/gitlab/credentials/route");
    const res = await POST(post({ token: "glpat-secret" }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      success: true,
      username: "alice-gl",
    });
    expect(mocks.externalFetch).toHaveBeenCalledWith(
      "https://gitlab.com/api/v4/user",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer glpat-secret",
        }),
      })
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        gitlab_username: "alice-gl",
        api_token: "cipher",
        token_iv: "iv-hex",
      }),
      { onConflict: "user_id" }
    );
    expect(JSON.stringify(upsert.mock.calls)).not.toContain("glpat-secret");
  });

  it("rejects a token GitLab does not accept and stores nothing", async () => {
    mocks.externalFetch.mockResolvedValue({ ok: false, status: 401 });

    const { POST } =
      await import("@/app/api/integrations/gitlab/credentials/route");
    const res = await POST(post({ token: "glpat-bad" }));

    expect(res.status).toBe(400);
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("rejects a missing or non-string token", async () => {
    const { POST } =
      await import("@/app/api/integrations/gitlab/credentials/route");
    expect((await POST(post({}))).status).toBe(400);
    expect((await POST(post({ token: 42 }))).status).toBe(400);
    expect(mocks.externalFetch).not.toHaveBeenCalled();
  });

  it("GET reports status without exposing the token", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { gitlab_username: "alice-gl", created_at: "2026-12-28" },
      error: null,
    });
    mocks.supabaseFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle }) }),
    });

    const { GET } =
      await import("@/app/api/integrations/gitlab/credentials/route");
    const res = await GET();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      connected: true,
      username: "alice-gl",
      connectedAt: "2026-12-28",
    });
  });

  it("DELETE disconnects only the caller's row", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({ delete: () => ({ eq }) });

    const { DELETE } =
      await import("@/app/api/integrations/gitlab/credentials/route");
    const res = await DELETE();

    expect(res.status).toBe(200);
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("getStoredGitLabToken decrypts, and fails soft to undefined", async () => {
    const { getStoredGitLabToken } = await import("@/lib/gitlab-credentials");
    const row = (data: unknown, error: unknown = null) =>
      mocks.supabaseFrom.mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data, error }),
          }),
        }),
      });

    row({ api_token: "cipher", token_iv: "iv-hex" });
    mocks.decryptToken.mockReturnValue("glpat-secret");
    await expect(getStoredGitLabToken("user-1")).resolves.toBe("glpat-secret");

    row(null);
    await expect(getStoredGitLabToken("user-1")).resolves.toBeUndefined();

    row({ api_token: "cipher", token_iv: "iv-hex" });
    mocks.decryptToken.mockReturnValue(null);
    await expect(getStoredGitLabToken("user-1")).resolves.toBeUndefined();
  });
});
