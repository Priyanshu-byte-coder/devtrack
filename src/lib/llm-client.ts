import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { groqChatCompletion } from "@/lib/groq";

export type LLMProvider = "groq" | "gemini" | "anthropic";

export interface LLMCompletionOptions {
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface LLMCompletionResult {
  text: string;
  provider: LLMProvider | null;
}

export interface StructuredJSONOptions<T> extends LLMCompletionOptions {
  validate: (value: unknown) => T | null;
}

export interface StructuredJSONResult<T> {
  data: T | null;
  provider: LLMProvider | null;
}

const DEFAULT_MAX_TOKENS = 2000;
const DEFAULT_TIMEOUT_MS = 20_000;

/** Returns true if at least one LLM provider API key is configured. */
export function hasConfiguredLLMProvider(): boolean {
  return Boolean(
    process.env.GROQ_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.ANTHROPIC_API_KEY
  );
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Extracts and parses JSON from an LLM response, stripping optional markdown
 * code fences or surrounding conversational prose. Returns `null` on failure.
 */
export function extractJSON(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*\n?([\s\S]*?)```/i);
  const cleaned = (fenced ? fenced[1] : raw).trim();

  if (!cleaned) return null;

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    if (start === -1) return null;
    const close = cleaned[start] === "[" ? "]" : "}";
    const end = cleaned.lastIndexOf(close);
    if (end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

/**
 * Parses and validates a raw LLM string against a schema/type-guard function.
 */
export function parseStructuredJSON<T>(
  raw: string,
  validate: (value: unknown) => T | null
): T | null {
  const parsed = extractJSON(raw);
  if (parsed === null || parsed === undefined) return null;
  return validate(parsed);
}

async function tryGroq(
  prompt: string,
  maxTokens: number,
  temperature: number | undefined,
  timeoutMs: number
): Promise<string | null> {
  if (!process.env.GROQ_API_KEY) return null;

  try {
    const res = await groqChatCompletion(
      {
        max_tokens: maxTokens,
        temperature,
        messages: [{ role: "user", content: prompt }],
      },
      { signal: AbortSignal.timeout(timeoutMs) }
    );

    if (!res.ok) {
      console.warn(`Groq API returned ${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch (err) {
    console.warn(
      "Groq provider failed:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

async function tryGemini(
  prompt: string,
  maxTokens: number,
  temperature: number | undefined,
  timeoutMs: number
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
  if (!apiKey) return null;

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-2.0-flash",
      generationConfig: {
        maxOutputTokens: maxTokens,
        ...(temperature !== undefined ? { temperature } : {}),
      },
    });
    const result = await withTimeout(
      model.generateContent(prompt),
      timeoutMs,
      "Gemini provider"
    );
    const text = result.response.text().trim();
    return text || null;
  } catch (err) {
    console.warn(
      "Gemini provider failed:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

async function tryAnthropic(
  prompt: string,
  maxTokens: number,
  temperature: number | undefined,
  timeoutMs: number
): Promise<string | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  try {
    const client = new Anthropic({ apiKey });
    const message = await withTimeout(
      client.messages.create({
        model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
        max_tokens: maxTokens,
        ...(temperature !== undefined ? { temperature } : {}),
        messages: [{ role: "user", content: prompt }],
      }),
      timeoutMs,
      "Anthropic provider"
    );

    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();
    return text || null;
  } catch (err) {
    console.warn(
      "Anthropic provider failed:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

const PROVIDER_CHAIN: Array<{
  name: LLMProvider;
  call: (
    prompt: string,
    maxTokens: number,
    temperature: number | undefined,
    timeoutMs: number
  ) => Promise<string | null>;
}> = [
  { name: "groq", call: tryGroq },
  { name: "gemini", call: tryGemini },
  { name: "anthropic", call: tryAnthropic },
];

/**
 * Generates a text completion with automatic multi-provider fallback:
 * Groq -> Gemini -> Anthropic.
 * Returns `{ text: "", provider: null }` when no provider succeeds so callers
 * can safely fall back to deterministic/rule-based output.
 */
export async function generateLLMCompletion(
  options: LLMCompletionOptions
): Promise<LLMCompletionResult> {
  const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  for (const provider of PROVIDER_CHAIN) {
    const text = await provider.call(
      options.prompt,
      maxTokens,
      options.temperature,
      timeoutMs
    );
    if (text) return { text, provider: provider.name };
  }

  return { text: "", provider: null };
}

/**
 * Generates and validates structured JSON across providers (Groq -> Gemini -> Anthropic).
 * If a provider returns malformed JSON or fails schema validation, automatically falls
 * back to the next provider before returning `{ data: null, provider: null }`.
 */
export async function generateStructuredJSON<T>(
  options: StructuredJSONOptions<T>
): Promise<StructuredJSONResult<T>> {
  const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  for (const provider of PROVIDER_CHAIN) {
    const text = await provider.call(
      options.prompt,
      maxTokens,
      options.temperature,
      timeoutMs
    );
    if (!text) continue;

    const validated = parseStructuredJSON(text, options.validate);
    if (validated !== null) {
      return { data: validated, provider: provider.name };
    }
    console.warn(
      `${provider.name} returned invalid structured JSON; trying next provider`
    );
  }

  return { data: null, provider: null };
}
