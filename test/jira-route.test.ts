import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  decryptToken: vi.fn(),
  isSafeUrl: vi.fn(),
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
  decryptToken: mocks.decryptToken,
}));
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: mocks.isSafeUrl,
}));

vi.stubGlobal("fetch", mocks.externalFetch);

import { GET } from "@/app/api/integrations/jira/route";

function mockCredentialsRow() {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({
      data: {
        id: "cred-1",
        jira_domain: "acme.atlassian.net",
        email: "dev@acme.com",
        api_token: "enc-token",
        token_iv: "enc-iv",
        project_key: "PROJ",
      },
      error: null,
    }),
  };
  mocks.supabaseFrom.mockReturnValue(chain);
}

describe("GET /api/integrations/jira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
    mocks.decryptToken.mockReturnValue("plain-jira-token");
    mocks.isSafeUrl.mockResolvedValue(true);
    mockCredentialsRow();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles Jira issues with missing nested statusCategory or fields without crashing", async () => {
    mocks.externalFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          issues: [
            {
              key: "PROJ-1",
              fields: {
                summary: "Missing statusCategory",
                status: { name: "Custom" },
                created: "2026-01-01T00:00:00Z",
                updated: "2026-01-01T00:00:00Z",
              },
            },
            {
              key: "PROJ-2",
              fields: {
                summary: "Completed task",
                status: { name: "Done", statusCategory: { key: "done" } },
                created: "2026-01-01T00:00:00Z",
                updated: "2026-01-01T02:00:00Z",
                resolutiondate: "2026-01-01T02:00:00Z",
                assignee: { displayName: "Alice" },
                priority: { name: "High" },
              },
            },
            {
              key: "PROJ-3",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await GET(
      new NextRequest("http://localhost/api/integrations/jira")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.metrics).toEqual({
      total: 3,
      toDo: 2,
      inProgress: 0,
      done: 1,
      avgTimeToClose: 2,
    });
    expect(body.recentIssues[0]).toMatchObject({
      key: "PROJ-1",
      status: "Custom",
      statusCategory: "new",
      resolved: null,
      assignee: null,
      priority: "Medium",
    });
    expect(body.recentIssues[2]).toMatchObject({
      key: "PROJ-3",
      summary: "",
      status: "Unknown",
      statusCategory: "new",
      resolved: null,
    });
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await GET(
      new NextRequest("http://localhost/api/integrations/jira")
    );
    expect(res.status).toBe(401);
  });
});
