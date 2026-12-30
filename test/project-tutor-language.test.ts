import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/project-tutor/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  groqChatCompletion: vi.fn(),
  getUpstashConfig: vi.fn(),
  checkAiQuota: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: vi.fn(),
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
}));

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeTutorRequest(
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
) {
  return new NextRequest("http://localhost/api/project-tutor", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function mockPublicRepo() {
  const snapshot = {
    fileTree: ["package.json", "src/index.ts"],
    keyFiles: [{ path: "package.json", excerpt: '{"name":"demo"}' }],
    recentCommits: [{ message: "init" }],
  };
  // Only the repo snapshot is cached; stored AI answers miss.
  mocks.cacheGet.mockImplementation(async (key: string) =>
    key.startsWith("project-tutor:grounded:") ? snapshot : null
  );
  mocks.githubRequest
    .mockResolvedValueOnce(
      jsonResponse({
        name: "demo",
        description: "Demo repo",
        topics: ["nextjs"],
        stargazers_count: 10,
        private: false,
        visibility: "public",
      })
    )
    .mockResolvedValueOnce(jsonResponse({ content: "IyBEZW1v" }))
    .mockResolvedValueOnce(jsonResponse({ TypeScript: 1000 }));
}

describe("POST /api/project-tutor — UI locale support", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "gsk-test");
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gho-test",
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.checkAiQuota.mockResolvedValue(null);
    mockPublicRepo();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["en", "What does demo do", "How is the codebase", "How would you scale"],
    ["es", "¿Qué hace demo", "¿Cómo se organiza", "¿Cómo escalarías"],
    ["hi", "demo क्या करता है", "कोड कैसे व्यवस्थित", "कैसे बढ़ाएँगे"],
    ["pt-BR", "O que demo faz", "Como o código", "Como você escalaria"],
  ])(
    "localizes fallback questions in %s",
    async (locale, easy, medium, advanced) => {
      mocks.groqChatCompletion.mockResolvedValueOnce(
        locale === "hi" || locale === "es"
          ? jsonResponse({}, 503)
          : jsonResponse({
              choices: [{ message: { content: "invalid JSON" } }],
            })
      );
      const response = await POST(
        makeTutorRequest(
          { repoUrl: "https://github.com/acme/demo", action: "questions" },
          { cookie: `devtrack-locale=${locale}` }
        )
      );
      expect(response.status).toBe(200);
      const { questions } = await response.json();
      expect(questions.easy[0]).toContain(easy);
      expect(questions.medium[0]).toContain(medium);
      expect(questions.advanced[0]).toContain(advanced);
      for (const group of [
        questions.easy,
        questions.medium,
        questions.advanced,
      ]) {
        expect(group).toHaveLength(3);
        for (const question of group) expect(question).toContain("demo");
      }
      expect(questions.easy[1]).toContain("TypeScript");
    }
  );

  it("writes analyze, questions, and chat prompts in Hindi and scales max_tokens", async () => {
    const hindiQuestions = {
      easy: [
        "यह प्रोजेक्ट क्या करता है?",
        "TypeScript क्यों चुना गया?",
        "demo कैसे चलाएँ?",
      ],
      medium: [
        "रूट स्ट्रक्चर कैसे काम करता है?",
        "कैशिंग क्यों जरूरी है?",
        "एरर हैंडलिंग कहाँ है?",
      ],
      advanced: [
        "demo को कैसे स्केल करेंगे?",
        "रेट लिमिट कैसे सुरक्षित करें?",
        "मॉनिटरिंग क्या जोड़ेंगे?",
      ],
    };

    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "यह Next.js प्रोजेक्ट विश्लेषण है।" } }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: JSON.stringify(hindiQuestions) } }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "यह कैश लेयर से प्रदर्शन सुधारता है।" } }],
        })
      );

    const cookieHeader = { cookie: "devtrack-locale=hi" };

    const analyzeRes = await POST(
      makeTutorRequest(
        { repoUrl: "https://github.com/acme/demo", action: "analyze" },
        cookieHeader
      )
    );
    expect(analyzeRes.status).toBe(200);
    expect(mocks.groqChatCompletion.mock.calls[0][0].max_tokens).toBe(3072);
    expect(
      mocks.groqChatCompletion.mock.calls[0][0].messages[0].content
    ).toContain("Hindi (हिन्दी)");

    mockPublicRepo();
    const questionsRes = await POST(
      makeTutorRequest(
        { repoUrl: "https://github.com/acme/demo", action: "questions" },
        cookieHeader
      )
    );
    expect(questionsRes.status).toBe(200);
    expect(await questionsRes.json()).toEqual({ questions: hindiQuestions });
    expect(mocks.groqChatCompletion.mock.calls[1][0].max_tokens).toBe(2100);
    expect(
      mocks.groqChatCompletion.mock.calls[1][0].messages[0].content
    ).toContain(
      'Keep the JSON keys ("easy", "medium", "advanced") in English.'
    );

    mockPublicRepo();
    const chatRes = await POST(
      makeTutorRequest(
        {
          repoUrl: "https://github.com/acme/demo",
          action: "chat",
          question: "How does caching work?",
        },
        cookieHeader
      )
    );
    expect(chatRes.status).toBe(200);
    expect(mocks.groqChatCompletion.mock.calls[2][0].max_tokens).toBe(1200);
    expect(
      mocks.groqChatCompletion.mock.calls[2][0].messages[0].content
    ).toContain("Hindi (हिन्दी)");
  });

  it("falls back to Accept-Language and preserves English defaults", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "Resumen en español." } }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: "English answer." } }],
        })
      );

    const esRes = await POST(
      makeTutorRequest(
        {
          repoUrl: "https://github.com/acme/demo",
          action: "chat",
          question: "What stack?",
        },
        { "accept-language": "es-ES,es;q=0.9" }
      )
    );
    expect(esRes.status).toBe(200);
    expect(mocks.groqChatCompletion.mock.calls[0][0].max_tokens).toBe(600);
    expect(
      mocks.groqChatCompletion.mock.calls[0][0].messages[0].content
    ).toContain("Spanish (Español)");

    mockPublicRepo();
    const enRes = await POST(
      makeTutorRequest({
        repoUrl: "https://github.com/acme/demo",
        action: "chat",
        question: "What stack?",
      })
    );
    expect(enRes.status).toBe(200);
    expect(mocks.groqChatCompletion.mock.calls[1][0].max_tokens).toBe(400);
    expect(
      mocks.groqChatCompletion.mock.calls[1][0].messages[0].content
    ).not.toContain("native script");
  });
});
