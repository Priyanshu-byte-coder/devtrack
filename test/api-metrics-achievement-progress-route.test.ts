import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/achievement-progress/route";
import { getServerSession } from "@/lib/server-session";
import { githubRequest } from "@/lib/github-request";
import { resolveAppUser } from "@/lib/resolve-user";
import { withMetricsCache } from "@/lib/metrics-cache";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    withMetricsCache: vi.fn((_opts, fn: () => Promise<unknown>) => fn()),
  };
});

function makeRequest(query = ""): NextRequest {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(
    `http://localhost:3000/api/metrics/achievement-progress${suffix}`
  );
}

describe("GET /api/metrics/achievement-progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(withMetricsCache).mockImplementation((_opts, fn) => fn());
    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "gho_test_token",
      githubId: "12345",
      githubLogin: "octocat",
    } as never);
    vi.mocked(resolveAppUser).mockResolvedValue({
      id: "user_1",
      username: "octocat",
    } as never);
  });

  it("returns 401 when there is no session", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);

    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 when GitHub rejects the token", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response("Bad credentials", { status: 401 })
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("degrades gracefully with 200 when GitHub GraphQL returns an error", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({ errors: [{ message: "GraphQL failed" }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        }
      )
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    consoleSpy.mockRestore();
  });

  it("returns 200 with achievement progress on the happy path", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              pullRequests: { totalCount: 15 },
              repositoryDiscussionComments: { totalCount: 3 },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
  });
});
