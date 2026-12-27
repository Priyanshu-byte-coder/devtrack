import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  quota: vi.fn(),
  refund: vi.fn(),
  generate: vi.fn(),
  getGenerativeModel: vi.fn(),
}));

mocks.getGenerativeModel.mockImplementation(() => ({
  generateContent: mocks.generate,
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: mocks.refund,
}));
vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel = mocks.getGenerativeModel;
  },
}));

import { POST } from "@/app/api/ai/roast/route";

function makeRequest(
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request("http://localhost/api/ai/roast", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/ai/roast — UI locale support", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GEMINI_API_KEY", "dummy");
    mocks.session.mockResolvedValue({ githubId: "101" });
    mocks.quota.mockResolvedValue(null);
    mocks.generate.mockResolvedValue({
      response: {
        candidates: [{ finishReason: "STOP" }],
        text: () => "Localized reply!",
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("writes the roast system instruction in Hindi and scales maxOutputTokens for devtrack-locale=hi", async () => {
    const res = await POST(
      makeRequest(
        {
          mode: "roast",
          stats: {
            commits: 5,
            languages: ["Python"],
            mergedPRs: 1,
            failedGoals: 2,
          },
        },
        { cookie: "devtrack-locale=hi" }
      )
    );

    expect(res.status).toBe(200);
    expect(mocks.getGenerativeModel).toHaveBeenCalledWith({
      model: "gemini-2.5-flash",
      systemInstruction: expect.stringContaining("Hindi (हिन्दी)"),
      generationConfig: { maxOutputTokens: 750 },
    });

    const config = mocks.getGenerativeModel.mock.calls[0][0] as {
      systemInstruction: string;
    };
    expect(config.systemInstruction).toContain("<user_stats>");
  });

  it("falls back to Accept-Language and preserves English defaults", async () => {
    await POST(
      makeRequest(
        { mode: "hype", stats: { commits: 20 } },
        { "accept-language": "es-ES,es;q=0.9" }
      )
    );
    expect(mocks.getGenerativeModel).toHaveBeenLastCalledWith({
      model: "gemini-2.5-flash",
      systemInstruction: expect.stringContaining("Spanish (Español)"),
      generationConfig: { maxOutputTokens: 375 },
    });

    await POST(makeRequest({ mode: "hype", stats: { commits: 20 } }));
    expect(mocks.getGenerativeModel).toHaveBeenLastCalledWith({
      model: "gemini-2.5-flash",
      systemInstruction: expect.not.stringContaining("native script"),
      generationConfig: { maxOutputTokens: 250 },
    });
  });
});
