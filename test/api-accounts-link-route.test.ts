import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/accounts/link/route";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function callPostHandler(_request?: NextRequest) {
  // src/app/api/accounts/link/route.ts accepts 0 parameters (export async function POST())
  // Cast to unknown function to accommodate calling with a request where test frameworks expect it
  return (POST as unknown as (req?: NextRequest) => ReturnType<typeof POST>)(
    _request
  );
}

describe("POST /api/accounts/link", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXTAUTH_URL: "https://devtrack.example.com",
      GITHUB_ID: "test-client-id",
      NODE_ENV: "test",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("Authentication", () => {
    it("returns 401 when there is no session and does not interact with Supabase", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const res = await callPostHandler(req);

      expect(res.status).toBe(401);
      expect(mocks.getServerSession).toHaveBeenCalledWith(authOptions);
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();

      const body = await res.json();
      expect(body).toEqual({ error: "Must be signed in to link an account" });
    });

    it("returns 401 when session has no githubId and does not interact with Supabase", async () => {
      mocks.getServerSession.mockResolvedValue({
        user: { name: "Test User" },
      });

      const req = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const res = await callPostHandler(req);

      expect(res.status).toBe(401);
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();

      const body = await res.json();
      expect(body).toEqual({ error: "Must be signed in to link an account" });
    });
  });

  describe("Successful account-linking flow", () => {
    it("returns the GitHub OAuth authorization URL and sets CSRF cookie on success", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "gh-12345",
        githubLogin: "octocat",
      });

      const req = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const res = await callPostHandler(req);

      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body).toHaveProperty("url");

      const parsedUrl = new URL(body.url);
      expect(parsedUrl.origin).toBe("https://github.com");
      expect(parsedUrl.pathname).toBe("/login/oauth/authorize");
      expect(parsedUrl.searchParams.get("client_id")).toBe("test-client-id");
      expect(parsedUrl.searchParams.get("redirect_uri")).toBe(
        "https://devtrack.example.com/api/auth/link-github/callback"
      );
      expect(parsedUrl.searchParams.get("scope")).toBe("read:user");

      const stateParam = parsedUrl.searchParams.get("state");
      expect(stateParam).toBeTruthy();
      expect(stateParam).toMatch(/^[a-f0-9]{64}\.gh-12345$/);

      // Verify the CSRF state cookie is set
      const stateCookie = res.cookies.get("link_github_state");
      expect(stateCookie).toBeDefined();
      expect(stateCookie?.value).toBe(stateParam);
      expect(stateCookie?.httpOnly).toBe(true);
      expect(stateCookie?.sameSite).toBe("lax");
      expect(stateCookie?.path).toBe("/");
      expect(stateCookie?.maxAge).toBe(600);
      expect(stateCookie?.secure).toBe(false);
    });

    it("sets secure cookie flag in production environment", async () => {
      vi.stubEnv("NODE_ENV", "production");
      mocks.getServerSession.mockResolvedValue({
        githubId: "gh-67890",
        githubLogin: "alice",
      });

      const req = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const res = await callPostHandler(req);

      expect(res.status).toBe(200);
      const stateCookie = res.cookies.get("link_github_state");
      expect(stateCookie).toBeDefined();
      expect(stateCookie?.secure).toBe(true);
      vi.unstubAllEnvs();
    });

    it("handles missing NEXTAUTH_URL and GITHUB_ID environment variables gracefully", async () => {
      delete process.env.NEXTAUTH_URL;
      delete process.env.GITHUB_ID;

      mocks.getServerSession.mockResolvedValue({
        githubId: "gh-fallback-user",
      });

      const req = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const res = await callPostHandler(req);

      expect(res.status).toBe(200);
      const body = await res.json();
      const parsedUrl = new URL(body.url);

      expect(parsedUrl.searchParams.get("client_id")).toBe("");
      expect(parsedUrl.searchParams.get("redirect_uri")).toBe(
        "/api/auth/link-github/callback"
      );
      expect(parsedUrl.searchParams.get("state")).toMatch(
        /^[a-f0-9]{64}\.gh-fallback-user$/
      );
    });

    it("generates a unique state nonce on every request", async () => {
      mocks.getServerSession.mockResolvedValue({
        githubId: "gh-unique",
      });

      const req1 = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });
      const req2 = new NextRequest("http://localhost/api/accounts/link", {
        method: "POST",
      });

      const res1 = await callPostHandler(req1);
      const res2 = await callPostHandler(req2);

      const body1 = await res1.json();
      const body2 = await res2.json();

      const state1 = new URL(body1.url).searchParams.get("state");
      const state2 = new URL(body2.url).searchParams.get("state");

      expect(state1).not.toBe(state2);
      expect(res1.cookies.get("link_github_state")?.value).toBe(state1);
      expect(res2.cookies.get("link_github_state")?.value).toBe(state2);
    });
  });
});
