import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const STATE = "nonce123.101";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "link_github_state" ? { name, value: STATE } : undefined,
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
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) =>
      table === "users"
        ? {
            select: () => ({
              eq: () => ({
                single: async () => ({ data: { id: "user-1" }, error: null }),
              }),
            }),
          }
        : { insert: mocks.insert },
  },
}));

import { GET } from "@/app/api/auth/link-github/callback/route";

const isTokenRequest = (url: string) => url.includes("/login/oauth/");

/** GitHub answers the token request with `token` and /user with `profile`. */
function githubAnswers(
  token: () => Promise<Response>,
  profile: () => Promise<Response> = async () =>
    Response.json({ id: 202, login: "alice-work" })
) {
  mocks.githubRequest.mockImplementation(async (url: string) =>
    isTokenRequest(url) ? token() : profile()
  );
}

const tokenOk = async () => Response.json({ access_token: "gho_secondary" });

async function settingsError(): Promise<string | null> {
  const res = await GET(
    new NextRequest(
      `http://localhost/api/auth/link-github/callback?code=abc&state=${STATE}`
    )
  );
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("location") as string);
  expect(location.pathname).toBe("/dashboard/settings");
  return location.searchParams.get("error");
}

describe("GET /api/auth/link-github/callback when GitHub fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXTAUTH_URL", "https://devtrack.example.com");
    mocks.getServerSession.mockResolvedValue({ githubId: "101" });
    mocks.insert.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports a failed token exchange when the request throws", async () => {
    githubAnswers(async () => {
      throw new TypeError("fetch failed");
    });

    expect(await settingsError()).toBe("token_exchange_failed");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("reports a failed token exchange when GitHub answers with an HTML error page", async () => {
    githubAnswers(
      async () =>
        new Response("<html>Unicorn! 502</html>", {
          status: 502,
          headers: { "content-type": "text/html" },
        })
    );

    expect(await settingsError()).toBe("token_exchange_failed");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("reports a rate limit when the profile request is rate-limited", async () => {
    githubAnswers(tokenOk, async () => {
      throw new GitHubRateLimitError(new Date(Date.now() + 60_000), 60);
    });

    expect(await settingsError()).toBe("rate_limited");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("reports a failed profile fetch when the profile request throws", async () => {
    githubAnswers(tokenOk, async () => {
      throw new Error("GitHub request queue timed out");
    });

    expect(await settingsError()).toBe("github_profile_failed");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("reports a failed profile fetch when the profile body is not JSON", async () => {
    githubAnswers(tokenOk, async () => new Response("not json"));

    expect(await settingsError()).toBe("github_profile_failed");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("still links the account when both requests succeed", async () => {
    githubAnswers(tokenOk);

    const res = await GET(
      new NextRequest(
        `http://localhost/api/auth/link-github/callback?code=abc&state=${STATE}`
      )
    );
    expect(new URL(res.headers.get("location") as string).search).toBe(
      "?success=account_linked"
    );
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({ github_id: "202", github_login: "alice-work" })
    );
  });
});
