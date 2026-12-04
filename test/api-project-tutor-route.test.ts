import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/project-tutor/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  groqChatCompletion: vi.fn(),
  getUpstashConfig: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
}));

function makeRequest(body: unknown) {
  return new NextRequest("http://localhost/api/project-tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function b64(text: string): string {
  return Buffer.from(text, "utf-8").toString("base64");
}

function mockSuccessfulGitHubResponses() {
  // Call order in fetchTutorRepoContext: repo, README, languages (parallel),
  // then git tree, then recent commits, then key-file contents in the order
  // selectKeyFiles picks them: package.json, src/app/page.tsx, src/lib/foo.ts.
  mocks.githubRequest
    .mockResolvedValueOnce(
      jsonResponse({
        name: "demo",
        description: "Demo repository",
        topics: ["nextjs"],
        stargazers_count: 12,
        default_branch: "main",
      })
    )
    .mockResolvedValueOnce(jsonResponse({ content: "IyBEZW1vIFJFQURNRQ==" }))
    .mockResolvedValueOnce(jsonResponse({ TypeScript: 1000, CSS: 100 }))
    .mockResolvedValueOnce(
      jsonResponse({
        tree: [
          { path: "package.json", type: "blob", size: 800 },
          { path: "src/app/page.tsx", type: "blob", size: 2000 },
          { path: "src/lib/foo.ts", type: "blob", size: 1500 },
          { path: "README.md", type: "blob", size: 500 },
          { path: "src", type: "tree" },
        ],
      })
    )
    .mockResolvedValueOnce(
      jsonResponse([
        { sha: "abc1234", commit: { message: "Add demo page\n\nBody" } },
        { sha: "def5678", commit: { message: "Initial commit" } },
      ])
    )
    .mockResolvedValueOnce(
      jsonResponse({
        content: b64('{"name":"demo","scripts":{"dev":"next dev"}}'),
      })
    )
    .mockResolvedValueOnce(
      jsonResponse({
        content: b64(
          "export default function Page() { return <h1>Demo</h1>; }"
        ),
      })
    )
    .mockResolvedValueOnce(
      jsonResponse({ content: b64("export const foo = 1;") })
    );
}

describe("POST /api/project-tutor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");

    mocks.getServerSession.mockResolvedValue({
      githubLogin: "alice",
      user: { email: "alice@example.com" },
    });

    mocks.getUpstashConfig.mockReturnValue(true);

    mocks.upstashRateLimitFixedWindow.mockResolvedValue({
      allowed: true,
      retryAfter: null,
    });

    mocks.groqChatCompletion.mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: "Project analysis" } }],
      })
    );
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 429 when the rate limiter rejects the request", async () => {
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({
      allowed: false,
      retryAfter: 42,
    });

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    expect(await response.json()).toEqual({
      error: "Rate limit exceeded. Try again later.",
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 400 when the repository URL is missing", async () => {
    const response = await POST(makeRequest({ action: "analyze" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "repo URL required",
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 400 when the GitHub URL is invalid", async () => {
    const response = await POST(
      makeRequest({
        repoUrl: "https://example.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid GitHub URL",
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("handles a GitHub rate-limit error without crashing", async () => {
    mocks.githubRequest.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 30)
    );

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(429);

    const body = await response.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
    expect(body.rateLimit).toHaveProperty("resetAt");
    expect(response.headers.get("Retry-After")).toBe("30");
  });

  it("returns the expected analysis response on the happy path", async () => {
    mockSuccessfulGitHubResponses();

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      analysis: "Project analysis",
      techStack: "TypeScript, CSS",
      description: "Demo repository",
    });

    // 3 primary calls + tree + commits + 3 key files.
    expect(mocks.githubRequest).toHaveBeenCalledTimes(8);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
  });

  it("grounds the analyze prompt in the file tree and key files", async () => {
    mockSuccessfulGitHubResponses();

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(200);
    const prompt = mocks.groqChatCompletion.mock.calls[0][0].messages[0]
      .content as string;
    expect(prompt).toContain("src/app/page.tsx");
    expect(prompt).toContain("package.json");
    expect(prompt).toContain("Add demo page");
    expect(prompt).toContain("not in the provided context");
  });

  it("still returns an analysis when the tree and commits fail", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(
        jsonResponse({
          name: "demo",
          description: "Demo repository",
          topics: ["nextjs"],
          stargazers_count: 12,
          default_branch: "main",
        })
      )
      .mockResolvedValueOnce(jsonResponse({ content: "IyBEZW1vIFJFQURNRQ==" }))
      .mockResolvedValueOnce(jsonResponse({ TypeScript: 1000 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }));

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "analyze",
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      analysis: "Project analysis",
      techStack: "TypeScript",
      description: "Demo repository",
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(5);
  });

  it("returns valid questions JSON from Groq without a retry", async () => {
    mockSuccessfulGitHubResponses();
    const valid = {
      easy: ["Easy one?", "Easy two?", "Easy three?"],
      medium: ["Medium one?", "Medium two?", "Medium three?"],
      advanced: ["Advanced one?", "Advanced two?", "Advanced three?"],
    };
    mocks.groqChatCompletion.mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: `\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``,
            },
          },
        ],
      })
    );

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "questions",
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ questions: valid });
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
  });

  it("returns repo-specific fallback questions, never the old generic list, when Groq output is garbage", async () => {
    mockSuccessfulGitHubResponses();
    // A fresh Response per call: a Response body can only be read once,
    // and the repair retry is a second callGroq invocation.
    mocks.groqChatCompletion.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({
          choices: [{ message: { content: "not json at all" } }],
        })
      )
    );

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "questions",
      })
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    const all = [
      ...body.questions.easy,
      ...body.questions.medium,
      ...body.questions.advanced,
    ];
    expect(all).toHaveLength(9);
    // One repair retry after the first garbage reply.
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
    for (const q of all) {
      expect(q).toContain("demo");
    }
    expect(all.join(" ")).toContain("TypeScript");
    expect(all.join(" ")).toContain("package.json");
    expect(all).not.toContain("What technologies did you use?");
    expect(all).not.toContain("How would you scale this?");
    expect(all).not.toContain("What would you do differently?");
    expect(all).not.toContain("How would you add authentication?");
  });
});
