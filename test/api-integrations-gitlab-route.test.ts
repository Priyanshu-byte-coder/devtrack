import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  encryptToken: vi.fn(),
  verifyGitLabToken: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/crypto", () => ({ encryptToken: mocks.encryptToken }));
vi.mock("@/lib/gitlab", () => ({
  verifyGitLabToken: mocks.verifyGitLabToken,
}));

import { DELETE, GET, POST } from "@/app/api/integrations/gitlab/route";

const URL_GITLAB = "http://localhost/api/integrations/gitlab";

function postRequest(body: string): NextRequest {
  return new NextRequest(URL_GITLAB, { method: "POST", body });
}

function signedIn() {
  mocks.getServerSession.mockResolvedValue({
    githubId: "gh-1",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  signedIn();
});

describe("/api/integrations/gitlab auth", () => {
  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    expect((await GET()).status).toBe(401);
    expect((await POST(postRequest("{}"))).status).toBe(401);
    expect((await DELETE()).status).toBe(401);
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 404 when the user row is missing", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    expect((await GET()).status).toBe(404);
  });
});

describe("GET /api/integrations/gitlab", () => {
  function storedRow(result: { data: unknown; error: unknown }) {
    const select = vi.fn();
    const chain = {
      select,
      eq: () => chain,
      maybeSingle: vi.fn().mockResolvedValue(result),
    };
    select.mockReturnValue(chain);
    mocks.supabaseFrom.mockReturnValue(chain);
    return select;
  }

  it("reports a connected account without the token", async () => {
    const select = storedRow({
      data: {
        gitlab_username: "alice-gl",
        created_at: "2026-12-20T00:00:00Z",
      },
      error: null,
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      connected: true,
      username: "alice-gl",
      connectedAt: "2026-12-20T00:00:00Z",
    });
    expect(select).toHaveBeenCalledWith("gitlab_username, created_at");
  });

  it("reports no connection", async () => {
    storedRow({ data: null, error: null });

    expect(await (await GET()).json()).toEqual({ connected: false });
  });

  it("returns 500 when the read fails", async () => {
    storedRow({ data: null, error: { message: "down" } });

    expect((await GET()).status).toBe(500);
  });
});

describe("POST /api/integrations/gitlab", () => {
  function upsertResult(error: unknown) {
    const upsert = vi.fn().mockResolvedValue({ error });
    mocks.supabaseFrom.mockReturnValue({ upsert });
    return upsert;
  }

  it("rejects invalid JSON", async () => {
    expect((await POST(postRequest("{"))).status).toBe(400);
  });

  it.each([
    ["no token", "{}"],
    ["a non-string token", JSON.stringify({ token: ["glpat"] })],
    ["a blank token", JSON.stringify({ token: "   " })],
    ["a token with spaces", JSON.stringify({ token: "glpat abc" })],
    ["a null body", "null"],
  ])("rejects %s", async (_label, body) => {
    expect((await POST(postRequest(body))).status).toBe(400);
    expect(mocks.verifyGitLabToken).not.toHaveBeenCalled();
  });

  it("does not save a token GitLab rejects", async () => {
    mocks.verifyGitLabToken.mockResolvedValue(null);

    const res = await POST(postRequest(JSON.stringify({ token: "glpat-bad" })));

    expect(res.status).toBe(400);
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("saves the token encrypted and never stores the plaintext", async () => {
    mocks.verifyGitLabToken.mockResolvedValue({ id: 42, username: "alice-gl" });
    mocks.encryptToken.mockReturnValue({ encrypted: "enc-hex", iv: "iv-hex" });
    const upsert = upsertResult(null);

    const res = await POST(
      postRequest(JSON.stringify({ token: "  glpat-good  " }))
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      connected: true,
      username: "alice-gl",
    });
    expect(mocks.verifyGitLabToken).toHaveBeenCalledWith("glpat-good");
    expect(mocks.encryptToken).toHaveBeenCalledWith("glpat-good");
    expect(mocks.supabaseFrom).toHaveBeenCalledWith("gitlab_credentials");
    const [row, options] = upsert.mock.calls[0];
    expect(row).toMatchObject({
      user_id: "user-1",
      gitlab_user_id: 42,
      gitlab_username: "alice-gl",
      access_token: "enc-hex",
      token_iv: "iv-hex",
    });
    expect(JSON.stringify(row)).not.toContain("glpat-good");
    expect(options).toEqual({ onConflict: "user_id" });
  });

  it("returns 500 when the save fails", async () => {
    mocks.verifyGitLabToken.mockResolvedValue({ id: 42, username: "alice-gl" });
    mocks.encryptToken.mockReturnValue({ encrypted: "enc-hex", iv: "iv-hex" });
    upsertResult({ message: "down" });

    const res = await POST(
      postRequest(JSON.stringify({ token: "glpat-good" }))
    );

    expect(res.status).toBe(500);
  });

  it("returns 500 when encryption is not configured", async () => {
    mocks.verifyGitLabToken.mockResolvedValue({ id: 42, username: "alice-gl" });
    mocks.encryptToken.mockImplementation(() => {
      throw new Error("ENCRYPTION_KEY is not set");
    });

    const res = await POST(
      postRequest(JSON.stringify({ token: "glpat-good" }))
    );

    expect(res.status).toBe(500);
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/integrations/gitlab", () => {
  function deleteResult(error: unknown) {
    const eq = vi.fn().mockResolvedValue({ error });
    mocks.supabaseFrom.mockReturnValue({ delete: () => ({ eq }) });
    return eq;
  }

  it("deletes only the signed-in user's row", async () => {
    const eq = deleteResult(null);

    const res = await DELETE();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ connected: false });
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("returns 500 when the delete fails", async () => {
    deleteResult({ message: "down" });

    expect((await DELETE()).status).toBe(500);
  });
});
