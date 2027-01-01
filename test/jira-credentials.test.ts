/**
 * Regression tests for Jira credential encryption at rest (#1797).
 *
 * Background
 * ----------
 * Jira API tokens are sensitive credentials. If stored in plaintext, a
 * database breach or misconfigured backup would expose every connected user's
 * Jira token directly.
 *
 * The fix applies AES-256-GCM authenticated encryption (via the project's
 * existing encryptToken/decryptToken helpers in src/lib/crypto.ts) before
 * persisting a credential and decrypts only when the token is needed for an
 * outbound Jira API call. The plaintext token is never written to the database
 * and never returned in any API response.
 *
 * These tests verify the complete credential lifecycle:
 *   - POST stores encrypted values, not plaintext
 *   - GET (credentials list) never exposes the token
 *   - DELETE removes the credential
 *   - GET (Jira data) decrypts and uses the token for Jira API calls
 *   - Decryption failures are handled gracefully
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// ─── hoisted mocks ──────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  encryptToken: vi.fn(),
  decryptToken: vi.fn(),
  externalFetch: vi.fn(),
  isSafeUrl: vi.fn(),
  rateLimit: vi.fn(async (): Promise<{ allowed: boolean }> => ({
    allowed: true,
  })),
}));

vi.mock("@/lib/upstash-rest", () => ({
  upstashRateLimitFixedWindow: mocks.rateLimit,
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
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: mocks.isSafeUrl,
}));

// Stub global fetch for Jira connection test and Jira API calls
vi.stubGlobal("fetch", mocks.externalFetch);

// ─── helpers ────────────────────────────────────────────────────────────────

const PLAINTEXT_TOKEN = "my-jira-api-token-abc123";
const ENCRYPTED_TOKEN = "aabbccdd11223344aabbccdd1122334400112233";
const ENCRYPTED_IV = "001122334455667788990011";

function authedSession() {
  mocks.getServerSession.mockResolvedValue({
    githubId: "gh-1",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
}

function credentialsPostRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest("http://localhost/api/integrations/jira/credentials", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function credentialsGetRequest(): NextRequest {
  return new NextRequest("http://localhost/api/integrations/jira/credentials");
}

function credentialsDeleteRequest(id?: string): NextRequest {
  const url = id
    ? `http://localhost/api/integrations/jira/credentials?id=${id}`
    : "http://localhost/api/integrations/jira/credentials";
  return new NextRequest(url, { method: "DELETE" });
}

function jiraDataGetRequest(): NextRequest {
  return new NextRequest("http://localhost/api/integrations/jira");
}

// ─── tests ───────────────────────────────────────────────────────────────────

describe("POST /api/integrations/jira/credentials — encryption at rest (#1797)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
    mocks.encryptToken.mockReturnValue({
      encrypted: ENCRYPTED_TOKEN,
      iv: ENCRYPTED_IV,
    });
    // Jira connection test passes
    mocks.externalFetch.mockResolvedValue({ ok: true });
  });

  it("stores the encrypted token, never the plaintext — regression for #1797", async () => {
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );

    expect(res.status).toBe(200);

    // encryptToken must have been called with the plaintext token
    expect(mocks.encryptToken).toHaveBeenCalledWith(PLAINTEXT_TOKEN);

    // The upsert payload must contain the ENCRYPTED value, not the plaintext
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        api_token: ENCRYPTED_TOKEN,
        token_iv: ENCRYPTED_IV,
      }),
      expect.any(Object)
    );
    expect(upsertMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ api_token: PLAINTEXT_TOKEN }),
      expect.any(Object)
    );
  });

  it("never returns the API token in the response body", async () => {
    mocks.supabaseFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );

    const body = await res.json();

    // The response must not contain the token in any form
    const serialised = JSON.stringify(body);
    expect(serialised).not.toContain(PLAINTEXT_TOKEN);
    expect(serialised).not.toContain(ENCRYPTED_TOKEN);
    expect(serialised).not.toContain("api_token");
    expect(serialised).not.toContain("token_iv");
  });

  it("validates the Jira connection before storing credentials", async () => {
    // Jira connectivity check fails
    mocks.externalFetch.mockResolvedValue({ ok: false });
    mocks.supabaseFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );

    expect(res.status).toBe(400);
    // Token must never be encrypted or stored when validation fails
    expect(mocks.encryptToken).not.toHaveBeenCalled();
  });

  it("returns 401 when the user is not authenticated", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );
    expect(res.status).toBe(401);
    expect(mocks.encryptToken).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid Jira domain format", async () => {
    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "not-a-valid-domain.example.com",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );
    expect(res.status).toBe(400);
    expect(mocks.encryptToken).not.toHaveBeenCalled();
  });

  it("returns 400 when required fields are missing", async () => {
    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({ jiraDomain: "mycompany.atlassian.net" })
    );
    expect(res.status).toBe(400);
    expect(mocks.encryptToken).not.toHaveBeenCalled();
  });

  it("passes an abort signal to the Jira connection test", async () => {
    mocks.supabaseFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );

    const init = mocks.externalFetch.mock.calls[0][1] as {
      signal?: AbortSignal;
    };
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("treats a stalled Jira as a connection failure instead of hanging", async () => {
    mocks.externalFetch.mockRejectedValue(
      new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError"
      )
    );
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await POST(
      credentialsPostRequest({
        jiraDomain: "mycompany.atlassian.net",
        email: "alice@example.com",
        apiToken: PLAINTEXT_TOKEN,
      })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/could not connect to jira/i);
    expect(mocks.encryptToken).not.toHaveBeenCalled();
    expect(upsertMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/integrations/jira/credentials — rate limit", () => {
  it("returns 429 without contacting Jira", async () => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.rateLimit.mockResolvedValueOnce({ allowed: false });
    const { POST } =
      await import("@/app/api/integrations/jira/credentials/route");

    const res = await POST(
      new NextRequest("http://localhost/api/integrations/jira/credentials", {
        method: "POST",
        body: JSON.stringify({
          jiraDomain: "acme.atlassian.net",
          email: "a@b.co",
          apiToken: "t",
        }),
      })
    );

    expect(res.status).toBe(429);
    expect(mocks.externalFetch).not.toHaveBeenCalled();
  });
});

describe("GET /api/integrations/jira/credentials — token never exposed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
  });

  it("lists credentials without including any token fields", async () => {
    // The route uses a column-restricted SELECT: "id, jira_domain, email,
    // project_key, is_active, created_at". The real Supabase client only
    // returns columns that are explicitly requested, so the mock should
    // reflect the same constraint — no api_token or token_iv in the response.
    const selectEq = vi.fn().mockResolvedValue({
      data: [
        {
          id: "cred-1",
          jira_domain: "mycompany.atlassian.net",
          email: "alice@example.com",
          project_key: "PROJ",
          is_active: true,
          created_at: "2026-01-01T00:00:00Z",
          // api_token and token_iv are intentionally absent — matching what
          // Supabase returns for a column-restricted SELECT.
        },
      ],
      error: null,
    });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: selectEq }),
    });

    const { GET } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await GET(credentialsGetRequest());

    expect(res.status).toBe(200);
    const body = await res.json();
    const serialised = JSON.stringify(body);

    // The response must not leak any token data
    expect(serialised).not.toContain(ENCRYPTED_TOKEN);
    expect(serialised).not.toContain(ENCRYPTED_IV);
    expect(serialised).not.toContain("api_token");
    expect(serialised).not.toContain("token_iv");

    // Public-safe fields must be present
    const cred = body.credentials[0];
    expect(cred.jira_domain).toBe("mycompany.atlassian.net");
    expect(cred.email).toBe("alice@example.com");
  });

  it("uses a column-restricted SELECT that excludes token columns", async () => {
    // This test verifies the route explicitly names the columns it fetches
    // rather than using select("*"), ensuring token fields can never leak.
    const selectMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    mocks.supabaseFrom.mockReturnValue({ select: selectMock });

    const { GET } =
      await import("@/app/api/integrations/jira/credentials/route");
    await GET(credentialsGetRequest());

    // The SELECT clause must name safe columns — it must NOT use "*"
    const selectArg: string = selectMock.mock.calls[0][0];
    expect(selectArg).not.toContain("*");
    expect(selectArg).toContain("id");
    expect(selectArg).toContain("jira_domain");
    expect(selectArg).toContain("email");
    expect(selectArg).not.toContain("api_token");
    expect(selectArg).not.toContain("token_iv");
  });

  it("returns an empty array when no credentials exist", async () => {
    const selectEq = vi.fn().mockResolvedValue({ data: [], error: null });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: selectEq }),
    });

    const { GET } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await GET(credentialsGetRequest());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.credentials).toEqual([]);
  });
});

describe("DELETE /api/integrations/jira/credentials — credential removal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
  });

  it("deletes a specific credential by ID", async () => {
    const deleteMock = vi.fn().mockResolvedValue({ error: null });
    const eqUserMock = vi.fn().mockReturnValue(deleteMock);
    const eqIdMock = vi.fn().mockReturnValue({ eq: eqUserMock });
    mocks.supabaseFrom.mockReturnValue({
      delete: vi.fn().mockReturnValue({ eq: eqIdMock }),
    });

    const { DELETE } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await DELETE(credentialsDeleteRequest("cred-1"));

    expect(res.status).toBe(200);
  });

  it("deletes all credentials for the user when no ID is provided", async () => {
    const deleteMock = vi.fn().mockResolvedValue({ error: null });
    const eqMock = vi.fn().mockReturnValue(deleteMock);
    mocks.supabaseFrom.mockReturnValue({
      delete: vi.fn().mockReturnValue({ eq: eqMock }),
    });

    const { DELETE } =
      await import("@/app/api/integrations/jira/credentials/route");
    const res = await DELETE(credentialsDeleteRequest());

    expect(res.status).toBe(200);
  });
});

describe("GET /api/integrations/jira — decryption and Jira API usage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
  });

  function stubStoredCredential() {
    const singleMock = vi.fn().mockResolvedValue({
      data: {
        id: "cred-1",
        jira_domain: "mycompany.atlassian.net",
        email: "alice@example.com",
        api_token: ENCRYPTED_TOKEN,
        token_iv: ENCRYPTED_IV,
        project_key: null,
      },
      error: null,
    });
    const limitMock = vi.fn().mockReturnValue({ single: singleMock });
    const eqActiveMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqUserMock = vi.fn().mockReturnValue({ eq: eqActiveMock });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqUserMock }),
    });
  }

  it("decrypts the stored token before calling the Jira API", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ issues: [] }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    await GET(jiraDataGetRequest());

    // decryptToken must be called with the encrypted values from the DB
    expect(mocks.decryptToken).toHaveBeenCalledWith(
      ENCRYPTED_TOKEN,
      ENCRYPTED_IV
    );

    // The Jira API call must use the decrypted token, not the encrypted blob
    const fetchCall = mocks.externalFetch.mock.calls[0];
    const [, callOptions] = fetchCall;
    const authHeader: string = callOptions.headers.Authorization;
    const expectedBasic = `Basic ${Buffer.from(`alice@example.com:${PLAINTEXT_TOKEN}`).toString("base64")}`;
    expect(authHeader).toBe(expectedBasic);
    expect(authHeader).not.toContain(ENCRYPTED_TOKEN);
  });

  it("returns 500 when decryption fails", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(null); // decryption failed

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/decrypt/i);
    // The Jira API must NOT be called when decryption fails
    expect(mocks.externalFetch).not.toHaveBeenCalled();
  });

  it("returns 404 when no active Jira credentials exist", async () => {
    const singleMock = vi
      .fn()
      .mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const limitMock = vi.fn().mockReturnValue({ single: singleMock });
    const eqActiveMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqUserMock = vi.fn().mockReturnValue({ eq: eqActiveMock });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqUserMock }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());

    expect(res.status).toBe(404);
  });

  it("never returns credential data in the Jira metrics response", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ issues: [] }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());

    const body = await res.json();
    const serialised = JSON.stringify(body);

    expect(serialised).not.toContain(PLAINTEXT_TOKEN);
    expect(serialised).not.toContain(ENCRYPTED_TOKEN);
    expect(serialised).not.toContain(ENCRYPTED_IV);
  });

  it("searches with the enhanced /rest/api/3/search/jql endpoint, not the removed /search", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ issues: [], isLast: true }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());
    expect(res.status).toBe(200);

    const url = new URL(String(mocks.externalFetch.mock.calls[0][0]));
    expect(url.origin).toBe("https://mycompany.atlassian.net");
    expect(url.pathname).toBe("/rest/api/3/search/jql");
    expect(url.searchParams.get("jql")).toBe(
      "project is not EMPTY ORDER BY updated DESC"
    );
    expect(url.searchParams.get("maxResults")).toBe("50");
    expect(url.searchParams.get("fields")?.split(",")).toEqual([
      "summary",
      "status",
      "created",
      "updated",
      "resolutiondate",
      "assignee",
      "priority",
    ]);
    // The SSRF guard must see the exact URL that is fetched.
    expect(mocks.isSafeUrl).toHaveBeenCalledWith(url.toString());
  });

  it("scopes the JQL to the saved project key", async () => {
    const singleMock = vi.fn().mockResolvedValue({
      data: {
        id: "cred-1",
        jira_domain: "mycompany.atlassian.net",
        email: "alice@example.com",
        api_token: ENCRYPTED_TOKEN,
        token_iv: ENCRYPTED_IV,
        project_key: "DEV",
      },
      error: null,
    });
    const limitMock = vi.fn().mockReturnValue({ single: singleMock });
    const eqActiveMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqUserMock = vi.fn().mockReturnValue({ eq: eqActiveMock });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqUserMock }),
    });
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ issues: [], isLast: true }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    await GET(jiraDataGetRequest());

    const url = new URL(String(mocks.externalFetch.mock.calls[0][0]));
    expect(url.pathname).toBe("/rest/api/3/search/jql");
    expect(url.searchParams.get("jql")).toBe(
      "project = DEV ORDER BY updated DESC"
    );
  });

  it("builds metrics from an enhanced-search response (no total/startAt)", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    const issue = (
      key: string,
      category: "new" | "indeterminate" | "done",
      resolved: string | null
    ) => ({
      key,
      fields: {
        summary: `Issue ${key}`,
        status: { name: category, statusCategory: { key: category } },
        created: "2026-12-01T00:00:00.000+0000",
        updated: "2026-12-02T00:00:00.000+0000",
        resolutiondate: resolved,
        assignee: { displayName: "Alice" },
        priority: { name: "High" },
      },
    });
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        isLast: true,
        issues: [
          issue("DEV-1", "new", null),
          issue("DEV-2", "indeterminate", null),
          issue("DEV-3", "done", "2026-12-01T10:00:00.000+0000"),
        ],
      }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.metrics).toEqual({
      total: 3,
      toDo: 1,
      inProgress: 1,
      done: 1,
      avgTimeToClose: 10,
    });
    expect(body.recentIssues.map((i: { key: string }) => i.key)).toEqual([
      "DEV-1",
      "DEV-2",
      "DEV-3",
    ]);
    expect(body.recentIssues[0]).toMatchObject({
      assignee: "Alice",
      priority: "High",
      resolved: null,
    });
  });

  it("returns 502 when Jira rejects the search", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: false,
      status: 410,
      json: async () => ({ errorMessages: ["Gone"] }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    const res = await GET(jiraDataGetRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Failed to fetch Jira data" });
  });

  it("passes an abort signal to the Jira search fetch", async () => {
    stubStoredCredential();
    mocks.decryptToken.mockReturnValue(PLAINTEXT_TOKEN);
    mocks.externalFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ issues: [] }),
    });

    const { GET } = await import("@/app/api/integrations/jira/route");
    await GET(jiraDataGetRequest());

    const init = mocks.externalFetch.mock.calls[0][1] as {
      signal?: AbortSignal;
    };
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
// ─── failure handling and request validation (#4576) ────────────────────────

const loadRoute = () => import("@/app/api/integrations/jira/credentials/route");

const VALID_BODY = {
  jiraDomain: "mycompany.atlassian.net",
  email: "alice@example.com",
  apiToken: PLAINTEXT_TOKEN,
};

function rawPostRequest(raw: string): NextRequest {
  return new NextRequest("http://localhost/api/integrations/jira/credentials", {
    method: "POST",
    body: raw,
  });
}

/** Supabase's `delete().eq()` chain resolves to `{ error }`, it does not throw. */
function mockDelete(result: () => Promise<unknown>, eqCalls: 1 | 2) {
  const tail = vi.fn().mockImplementation(result);
  const chain = eqCalls === 1 ? { eq: tail } : { eq: () => ({ eq: tail }) };
  mocks.supabaseFrom.mockReturnValue({
    delete: vi.fn().mockReturnValue(chain),
  });
}

describe("POST /api/integrations/jira/credentials — database failures (#4576)", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
    mocks.encryptToken.mockReturnValue({
      encrypted: ENCRYPTED_TOKEN,
      iv: ENCRYPTED_IV,
    });
    mocks.externalFetch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("returns 500, not success, when the credential write returns an error", async () => {
    const upsertMock = vi
      .fn()
      .mockResolvedValue({ error: { message: "db down: secret detail" } });
    mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });

    const { POST } = await loadRoute();
    const res = await POST(credentialsPostRequest(VALID_BODY));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBeUndefined();
    expect(typeof body.error).toBe("string");
    // The database message is logged, never returned to the client
    expect(JSON.stringify(body)).not.toContain("secret detail");
  });

  it("returns 500, not an unhandled throw, when the credential write rejects", async () => {
    mocks.supabaseFrom.mockReturnValue({
      upsert: vi.fn().mockRejectedValue(new Error("connection reset")),
    });

    const { POST } = await loadRoute();
    const res = await POST(credentialsPostRequest(VALID_BODY));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("connection reset");
  });

  it("still returns success when the write succeeds", async () => {
    mocks.supabaseFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { POST } = await loadRoute();
    const res = await POST(credentialsPostRequest(VALID_BODY));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
  });
});

describe("POST /api/integrations/jira/credentials — request validation (#4576)", () => {
  const upsertMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.isSafeUrl.mockResolvedValue(true);
    mocks.encryptToken.mockReturnValue({
      encrypted: ENCRYPTED_TOKEN,
      iv: ENCRYPTED_IV,
    });
    mocks.externalFetch.mockResolvedValue({ ok: true });
    upsertMock.mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({ upsert: upsertMock });
  });

  /** A rejected request must never reach Jira, the encryptor or the database. */
  function expectNothingHappened() {
    expect(mocks.externalFetch).not.toHaveBeenCalled();
    expect(mocks.encryptToken).not.toHaveBeenCalled();
    expect(upsertMock).not.toHaveBeenCalled();
  }

  it("returns 400 for malformed JSON", async () => {
    const { POST } = await loadRoute();
    const res = await POST(rawPostRequest("{not json"));
    expect(res.status).toBe(400);
    expectNothingHappened();
  });

  it.each([
    ["null", "null"],
    ["an array", "[]"],
    ["a number", "5"],
    ["a string", '"credentials"'],
    ["a boolean", "true"],
  ])("returns 400 when the body is %s", async (_label, raw) => {
    const { POST } = await loadRoute();
    const res = await POST(rawPostRequest(raw));
    expect(res.status).toBe(400);
    expectNothingHappened();
  });

  it.each([
    ["jiraDomain is an array", { jiraDomain: ["mycompany.atlassian.net"] }],
    ["jiraDomain is an object", { jiraDomain: { host: "x.atlassian.net" } }],
    ["jiraDomain is a number", { jiraDomain: 5 }],
    ["email is an array", { email: ["alice@example.com"] }],
    ["email is an object", { email: { address: "alice@example.com" } }],
    ["email is a number", { email: 5 }],
    ["apiToken is a number", { apiToken: 123 }],
    ["apiToken is an array", { apiToken: [PLAINTEXT_TOKEN] }],
    ["apiToken is an object", { apiToken: { value: PLAINTEXT_TOKEN } }],
    ["projectKey is an array", { projectKey: ["PROJ"] }],
    ["projectKey is an object", { projectKey: { key: "PROJ" } }],
    ["projectKey is a number", { projectKey: 5 }],
    ["projectKey is true", { projectKey: true }],
  ])("returns 400 when %s", async (_label, patch) => {
    const { POST } = await loadRoute();
    const res = await POST(credentialsPostRequest({ ...VALID_BODY, ...patch }));
    expect(res.status).toBe(400);
    expectNothingHappened();
  });

  it("stores a valid project key", async () => {
    const { POST } = await loadRoute();
    const res = await POST(
      credentialsPostRequest({ ...VALID_BODY, projectKey: "PROJ" })
    );
    expect(res.status).toBe(200);
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ project_key: "PROJ" }),
      expect.any(Object)
    );
  });

  it.each([
    ["omitted", {}],
    ["null", { projectKey: null }],
    ["an empty string", { projectKey: "" }],
  ])("still accepts a project key that is %s", async (_label, patch) => {
    const { POST } = await loadRoute();
    const res = await POST(credentialsPostRequest({ ...VALID_BODY, ...patch }));
    expect(res.status).toBe(200);
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ project_key: null }),
      expect.any(Object)
    );
  });
});

describe("DELETE /api/integrations/jira/credentials — database failures (#4576)", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    authedSession();
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it.each([
    ["one credential", "cred-1", 2],
    ["all credentials", undefined, 1],
  ] as const)(
    "returns 500, not success, when deleting %s returns an error",
    async (_label, id, eqCalls) => {
      mockDelete(
        () => Promise.resolve({ error: { message: "db down: secret detail" } }),
        eqCalls
      );

      const { DELETE } = await loadRoute();
      const res = await DELETE(credentialsDeleteRequest(id));

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.success).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("secret detail");
    }
  );

  it.each([
    ["one credential", "cred-1", 2],
    ["all credentials", undefined, 1],
  ] as const)(
    "returns 500, not an unhandled throw, when deleting %s rejects",
    async (_label, id, eqCalls) => {
      mockDelete(() => Promise.reject(new Error("connection reset")), eqCalls);

      const { DELETE } = await loadRoute();
      const res = await DELETE(credentialsDeleteRequest(id));

      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toContain(
        "connection reset"
      );
    }
  );

  it("still returns success when the delete works", async () => {
    mockDelete(() => Promise.resolve({ error: null }), 2);

    const { DELETE } = await loadRoute();
    const res = await DELETE(credentialsDeleteRequest("cred-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
  });
});
