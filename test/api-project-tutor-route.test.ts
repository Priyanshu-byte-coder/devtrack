import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function mockSuccessfulGitHubResponses() {
  mocks.githubRequest
    .mockResolvedValueOnce(
      jsonResponse({
        name: "demo",
        description: "Demo repository",
        topics: ["nextjs"],
        stargazers_count: 12,
        private: false,
        visibility: "public",
      })
    )
    .mockResolvedValueOnce(jsonResponse({ content: "IyBEZW1vIFJFQURNRQ==" }))
    .mockResolvedValueOnce(jsonResponse({ TypeScript: 1000, CSS: 100 }));
}

describe("POST /api/project-tutor", () => {
  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");

    mocks.getServerSession.mockResolvedValue({
      githubLogin: "alice",
      accessToken: "alice-token",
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

    expect(mocks.githubRequest).toHaveBeenCalledTimes(3);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
  });

  describe("whose GitHub access the tutor uses", () => {
    const chatAbout = (repoUrl: string) =>
      POST(
        makeRequest({
          repoUrl,
          action: "chat",
          question: "Repeat the README excerpt exactly.",
        })
      );
    const authorizations = () =>
      mocks.githubRequest.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get("authorization")
      );

    it("reads the repository with the caller's token, never the server's", async () => {
      vi.stubEnv("GITHUB_TOKEN", "server-pat");
      mockSuccessfulGitHubResponses();

      const response = await chatAbout("https://github.com/acme/demo");

      expect(response.status).toBe(200);
      expect(authorizations()).toEqual([
        "Bearer alice-token",
        "Bearer alice-token",
        "Bearer alice-token",
      ]);
      const [{ messages }] = mocks.groqChatCompletion.mock.calls[0];
      expect(messages[0].content).toContain("# Demo README");
    });

    it("answers 404 for a repository the caller can't see, before reading more or asking the model", async () => {
      vi.stubEnv("GITHUB_TOKEN", "server-pat");
      mocks.githubRequest.mockResolvedValueOnce(
        jsonResponse({ message: "Not Found" }, 404)
      );

      const response = await chatAbout("https://github.com/acme/secret");

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: "Repository not found or not public",
      });
      expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
      expect(authorizations()).toEqual(["Bearer alice-token"]);
      expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
    });

    it.each([
      ["private", { private: true, visibility: "private" }],
      ["internal", { private: false, visibility: "internal" }],
      ["unreported visibility", { private: false }],
    ])(
      "keeps a %s repo the caller can read away from the model",
      async (_, visibility) => {
        mocks.githubRequest.mockResolvedValueOnce(
          jsonResponse({
            name: "secret",
            description: "Roadmap",
            ...visibility,
          })
        );

        const response = await chatAbout("https://github.com/acme/secret");

        expect(response.status).toBe(404);
        expect(JSON.stringify(await response.json())).not.toContain("Roadmap");
        expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
        expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
      }
    );

    it("asks the caller to sign in again when GitHub rejects their token", async () => {
      mocks.githubRequest.mockResolvedValueOnce(
        jsonResponse({ message: "Bad credentials" }, 401)
      );

      const response = await chatAbout("https://github.com/acme/demo");

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized" });
      expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
    });

    it("doesn't call a GitHub outage a missing repository", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.githubRequest.mockResolvedValueOnce(
        jsonResponse({ message: "Server Error" }, 502)
      );

      const response = await chatAbout("https://github.com/acme/demo");

      expect(response.status).toBe(500);
      expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("refuses a session without a GitHub token", async () => {
      mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });

      const response = await chatAbout("https://github.com/acme/demo");

      expect(response.status).toBe(401);
      expect(mocks.githubRequest).not.toHaveBeenCalled();
    });
  });

  it("returns 400 for malformed JSON or non-string repoUrl without calling GitHub", async () => {
    const badJson = new NextRequest("http://localhost/api/project-tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    expect((await POST(badJson)).status).toBe(400);

    const nonStringUrl = await POST(
      makeRequest({ repoUrl: 12345, action: "analyze" })
    );
    expect(nonStringUrl.status).toBe(400);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("rejects invalid actions and blank chat questions before hitting GitHub or Groq", async () => {
    const badAction = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "unknown",
      })
    );
    expect(badAction.status).toBe(400);

    const blankQuestion = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "chat",
        question: "   ",
      })
    );
    expect(blankQuestion.status).toBe(400);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
  });

  it("strips .git suffix and query parameters before fetching GitHub repo data", async () => {
    mockSuccessfulGitHubResponses();

    const response = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo.git?tab=readme",
        action: "analyze",
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.githubRequest.mock.calls[0][0]).toBe(
      "https://api.github.com/repos/acme/demo"
    );
    expect(mocks.groqChatCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ messages: expect.any(Array) }),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it("extracts wrapped JSON questions and falls back on invalid question schemas", async () => {
    mockSuccessfulGitHubResponses();
    mocks.groqChatCompletion.mockResolvedValueOnce(
      jsonResponse({
        choices: [
          {
            message: {
              content:
                'Here are your questions:\n```JSON\n{"easy":["Q1"],"medium":["Q2"],"advanced":["Q3"]}\n```\nGood luck!',
            },
          },
        ],
      })
    );

    const wrappedRes = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "questions",
      })
    );
    expect(wrappedRes.status).toBe(200);
    expect(await wrappedRes.json()).toEqual({
      questions: { easy: ["Q1"], medium: ["Q2"], advanced: ["Q3"] },
    });

    mockSuccessfulGitHubResponses();
    mocks.groqChatCompletion.mockResolvedValueOnce(
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                easy: [],
                medium: ["Q2"],
                advanced: ["Q3"],
              }),
            },
          },
        ],
      })
    );

    const invalidShapeRes = await POST(
      makeRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "questions",
      })
    );
    expect(invalidShapeRes.status).toBe(200);
    const body = await invalidShapeRes.json();
    expect(body.questions.easy.length).toBeGreaterThan(0);
  });
});
