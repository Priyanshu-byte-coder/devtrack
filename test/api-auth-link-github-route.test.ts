import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/auth/link-github/route";
import { authOptions } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const CLIENT_ID = "test-client-id";
const BASE_URL = "https://devtrack.example.com";
const CALLBACK_URL = `${BASE_URL}/api/auth/link-github/callback`;

describe("GET /api/auth/link-github", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXTAUTH_URL", BASE_URL);
    vi.stubEnv("GITHUB_ID", CLIENT_ID);
    vi.stubEnv("NODE_ENV", "test");
    mocks.getServerSession.mockResolvedValue({ githubId: "101" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([null, { user: { name: "Example user" } }])(
    "rejects a request without an authenticated GitHub ID (%j)",
    async (session) => {
      mocks.getServerSession.mockResolvedValue(session);

      const response = await GET();

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: "Must be signed in to link an account",
      });
      expect(mocks.getServerSession).toHaveBeenCalledWith(authOptions);
      expect(response.headers.get("location")).toBeNull();
      expect(response.cookies.get("link_github_state")).toBeUndefined();
    }
  );

  it("redirects the Settings link to an explicitly scoped GitHub authorization", async () => {
    const response = await GET();

    expect(response.status).toBe(307);
    const authorization = new URL(response.headers.get("location")!);
    expect(authorization.origin).toBe("https://github.com");
    expect(authorization.pathname).toBe("/login/oauth/authorize");
    expect(authorization.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(authorization.searchParams.get("redirect_uri")).toBe(CALLBACK_URL);
    expect(authorization.searchParams.get("scope")).toBe("read:user");

    const state = authorization.searchParams.get("state");
    expect(state).toMatch(/^[a-f0-9]{64}\.101$/);
    expect(response.cookies.get("link_github_state")?.value).toBe(state);
  });

  it.each([
    ["test", false],
    ["production", true],
  ] as const)("protects the state cookie in %s", async (nodeEnv, secure) => {
    vi.stubEnv("NODE_ENV", nodeEnv);

    const response = await GET();
    const state = new URL(response.headers.get("location")!).searchParams.get(
      "state"
    );

    expect(response.cookies.get("link_github_state")).toMatchObject({
      value: state,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
      secure,
    });
  });

  it("generates a fresh nonce on each request and binds state to the requesting account", async () => {
    const first = await GET();
    const second = await GET();
    mocks.getServerSession.mockResolvedValue({ githubId: "202" });
    const other = await GET();

    const states = [first, second, other].map((response) => {
      const state = new URL(response.headers.get("location")!).searchParams.get(
        "state"
      );
      expect(response.cookies.get("link_github_state")?.value).toBe(state);
      return state!;
    });

    expect(states[0]).toMatch(/^[a-f0-9]{64}\.101$/);
    expect(states[1]).toMatch(/^[a-f0-9]{64}\.101$/);
    expect(states[2]).toMatch(/^[a-f0-9]{64}\.202$/);
    expect(new Set(states.map((state) => state.split(".")[0])).size).toBe(3);
  });
});
