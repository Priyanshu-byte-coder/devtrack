import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  cookieValue: undefined as string | undefined,
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  insert: vi.fn(),
  single: vi.fn(),
  invalidateUserMetricsCache: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "link_github_state" && mocks.cookieValue !== undefined
        ? { name, value: mocks.cookieValue }
        : undefined,
  }),
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/crypto", () => ({
  encryptToken: (token: string) => ({ encrypted: `enc:${token}`, iv: "iv" }),
}));
vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: mocks.invalidateUserMetricsCache,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) =>
      table === "users"
        ? { select: () => ({ eq: () => ({ single: mocks.single }) }) }
        : { insert: mocks.insert },
  },
}));

import { GET } from "@/app/api/auth/link-github/callback/route";

const STATE = "nonce123.101";

function callback(params: Record<string, string>) {
  const url = new URL("http://localhost/api/auth/link-github/callback");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return GET(new NextRequest(url));
}

function settingsParams(res: Response): URLSearchParams {
  const location = res.headers.get("location");
  expect(location).toBeTruthy();
  const url = new URL(location as string);
  expect(url.pathname).toBe("/dashboard/settings");
  return url.searchParams;
}

describe("GET /api/auth/link-github/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXTAUTH_URL", "https://devtrack.example.com");
    mocks.cookieValue = STATE;
    mocks.getServerSession.mockResolvedValue({ githubId: "101" });
    mocks.single.mockResolvedValue({ data: { id: "user-1" }, error: null });
    mocks.insert.mockResolvedValue({ error: null });
    mocks.invalidateUserMetricsCache.mockResolvedValue(undefined);
    // Like GitHub: an empty or missing code gets an error, not a token.
    mocks.githubRequest.mockImplementation(
      async (url: string, init?: { body?: URLSearchParams }) => {
        if (!url.includes("access_token")) {
          return Response.json({ id: 202, login: "alice-work" });
        }
        return init?.body?.get("code")
          ? Response.json({ access_token: "gho_secondary" })
          : Response.json({ error: "bad_verification_code" });
      }
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports a cancelled link when the user denies access on GitHub", async () => {
    const res = await callback({
      error: "access_denied",
      error_description: "The user has denied your application access.",
      state: STATE,
    });

    expect(res.status).toBe(302);
    expect(settingsParams(res).get("error")).toBe("oauth_cancelled");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
  });

  it("does not exchange a code when GitHub returns another authorization error", async () => {
    const res = await callback({
      error: "redirect_uri_mismatch",
      state: STATE,
    });

    expect(settingsParams(res).get("error")).toBe("token_exchange_failed");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("does not exchange an empty code when GitHub sends none", async () => {
    const res = await callback({ state: STATE });

    expect(settingsParams(res).get("error")).toBe("token_exchange_failed");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("checks the state before reporting a cancellation", async () => {
    mocks.cookieValue = "other.101";
    const res = await callback({ error: "access_denied", state: STATE });

    expect(settingsParams(res).get("error")).toBe("invalid_state");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
  });

  it("rejects a state issued to a different signed-in user", async () => {
    mocks.getServerSession.mockResolvedValue({ githubId: "999" });
    const res = await callback({ code: "abc", state: STATE });

    expect(settingsParams(res).get("error")).toBe("invalid_state");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
  });

  it("links the account and invalidates metrics caches when GitHub returns a code", async () => {
    const res = await callback({ code: "abc", state: STATE });

    expect(settingsParams(res).get("success")).toBe("account_linked");
    expect(mocks.insert).toHaveBeenCalledWith({
      user_id: "user-1",
      github_id: "202",
      github_login: "alice-work",
      access_token_encrypted: "enc:gho_secondary",
      access_token_iv: "iv",
    });
    expect(mocks.invalidateUserMetricsCache).toHaveBeenCalledTimes(2);
    expect(mocks.invalidateUserMetricsCache).toHaveBeenCalledWith("user-1");
    expect(mocks.invalidateUserMetricsCache).toHaveBeenCalledWith("101");
    const tokenBody = mocks.githubRequest.mock.calls[0][1].body;
    expect(String(tokenBody)).toContain("code=abc");
  });

  it("does not invalidate metrics caches when the account is already linked (23505)", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "23505" } });
    const res = await callback({ code: "abc", state: STATE });

    expect(res.status).toBe(302);
    expect(settingsParams(res).get("error")).toBe("already_linked");
    expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
  });

  it("does not invalidate metrics caches when inserting the linked account fails", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "08006" } });
    const res = await callback({ code: "abc", state: STATE });

    expect(res.status).toBe(302);
    expect(settingsParams(res).get("error")).toBe("insert_failed");
    expect(mocks.invalidateUserMetricsCache).not.toHaveBeenCalled();
  });
});
