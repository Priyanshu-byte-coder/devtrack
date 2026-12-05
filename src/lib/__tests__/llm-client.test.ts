import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockGroqChatCompletion = vi.fn();
const mockGeminiGenerateContent = vi.fn();
const mockAnthropicCreate = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: (...args: unknown[]) => mockGroqChatCompletion(...args),
}));

vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: vi.fn().mockImplementation(function () {
    return {
      getGenerativeModel: () => ({
        generateContent: (...args: unknown[]) =>
          mockGeminiGenerateContent(...args),
      }),
    };
  }),
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn().mockImplementation(function () {
    return {
      messages: {
        create: (...args: unknown[]) => mockAnthropicCreate(...args),
      },
    };
  }),
}));

import {
  extractJSON,
  generateLLMCompletion,
  generateStructuredJSON,
  hasConfiguredLLMProvider,
  parseStructuredJSON,
} from "@/lib/llm-client";

describe("hasConfiguredLLMProvider", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns false when no provider key is set", () => {
    expect(hasConfiguredLLMProvider()).toBe(false);
  });

  it("returns true when any supported provider key is set", () => {
    process.env.GEMINI_API_KEY = "gemini-key";
    expect(hasConfiguredLLMProvider()).toBe(true);
  });
});

describe("generateLLMCompletion", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns Groq response when Groq succeeds", async () => {
    process.env.GROQ_API_KEY = "groq-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    mockGroqChatCompletion.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "  Groq output  " } }],
      }),
    });

    const result = await generateLLMCompletion({ prompt: "Hello" });

    expect(result).toEqual({ text: "Groq output", provider: "groq" });
    expect(mockGeminiGenerateContent).not.toHaveBeenCalled();
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });

  it("falls back to Gemini when Groq fails", async () => {
    process.env.GROQ_API_KEY = "groq-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    mockGroqChatCompletion.mockResolvedValue({ ok: false, status: 503 });
    mockGeminiGenerateContent.mockResolvedValue({
      response: { text: () => "  Gemini output  " },
    });

    const result = await generateLLMCompletion({ prompt: "Hello" });

    expect(result).toEqual({ text: "Gemini output", provider: "gemini" });
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });

  it("falls back to Anthropic when Groq and Gemini fail", async () => {
    process.env.GROQ_API_KEY = "groq-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    process.env.ANTHROPIC_API_KEY = "anthropic-key";
    mockGroqChatCompletion.mockRejectedValue(new Error("network error"));
    mockGeminiGenerateContent.mockRejectedValue(new Error("quota exceeded"));
    mockAnthropicCreate.mockResolvedValue({
      content: [{ type: "text", text: "  Anthropic output  " }],
    });

    const result = await generateLLMCompletion({ prompt: "Hello" });

    expect(result).toEqual({
      text: "Anthropic output",
      provider: "anthropic",
    });
  });

  it("falls back when Gemini times out", async () => {
    process.env.GEMINI_API_KEY = "gemini-key";
    process.env.ANTHROPIC_API_KEY = "anthropic-key";
    mockGeminiGenerateContent.mockImplementation(
      () => new Promise(() => {}) // never resolves
    );
    mockAnthropicCreate.mockResolvedValue({
      content: [{ type: "text", text: "Anthropic after timeout" }],
    });

    const result = await generateLLMCompletion({
      prompt: "Hello",
      timeoutMs: 15,
    });

    expect(result).toEqual({
      text: "Anthropic after timeout",
      provider: "anthropic",
    });
  });

  it("returns empty text and null provider when all providers fail or are unconfigured", async () => {
    const result = await generateLLMCompletion({ prompt: "Hello" });
    expect(result).toEqual({ text: "", provider: null });
  });
});

describe("extractJSON & parseStructuredJSON", () => {
  it("parses JSON wrapped in markdown fences and prose", () => {
    expect(extractJSON('```json\n{"archetype":"Builder"}\n```')).toEqual({
      archetype: "Builder",
    });
    expect(
      extractJSON(
        'Sure! Here is it:\n```json\n{"archetype":"Architect"}\n```\nEnjoy [1]!'
      )
    ).toEqual({
      archetype: "Architect",
    });
    expect(
      extractJSON('Here is your result: {"score": 95} Hope that helps!')
    ).toEqual({
      score: 95,
    });
  });

  it("returns null for invalid JSON or failed schema validation", () => {
    expect(extractJSON("not json at all")).toBeNull();
    const validate = (v: unknown) =>
      v &&
      typeof v === "object" &&
      typeof (v as { name?: unknown }).name === "string"
        ? { name: (v as { name: string }).name }
        : null;

    expect(parseStructuredJSON('{"name": 123}', validate)).toBeNull();
    expect(parseStructuredJSON('{"name": "DevTrack"}', validate)).toEqual({
      name: "DevTrack",
    });
  });
});

describe("generateStructuredJSON", () => {
  const originalEnv = process.env;

  const validateReport = (v: unknown): { title: string } | null => {
    if (
      v &&
      typeof v === "object" &&
      typeof (v as { title?: unknown }).title === "string"
    ) {
      return { title: (v as { title: string }).title };
    }
    return null;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("falls back to Gemini when Groq returns invalid schema JSON", async () => {
    process.env.GROQ_API_KEY = "groq-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    mockGroqChatCompletion.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"wrongField": true}' } }],
      }),
    });
    mockGeminiGenerateContent.mockResolvedValue({
      response: { text: () => '```json\n{"title":"Valid Report"}\n```' },
    });

    const result = await generateStructuredJSON({
      prompt: "Return JSON",
      validate: validateReport,
    });

    expect(result).toEqual({
      data: { title: "Valid Report" },
      provider: "gemini",
    });
  });

  it("returns null data when all providers fail validation", async () => {
    process.env.GROQ_API_KEY = "groq-key";
    mockGroqChatCompletion.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "sorry I cannot do that" } }],
      }),
    });

    const result = await generateStructuredJSON({
      prompt: "Return JSON",
      validate: validateReport,
    });

    expect(result).toEqual({ data: null, provider: null });
  });
});
