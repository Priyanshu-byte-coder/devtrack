import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sdk from "@anthropic-ai/sdk";

const loggerInfo = vi.fn();

vi.mock("@sentry/nextjs", () => ({
  logger: { info: (...args: unknown[]) => loggerInfo(...args) },
}));
vi.mock("server-only", () => ({}));

import {
  AI_USAGE_MESSAGE,
  classifyAiError,
  recordAiUsage,
  type AiUsageRecord,
} from "@/lib/ai-usage";

const BASE: AiUsageRecord = {
  feature: "weekly_summary",
  provider: "anthropic",
  model: "claude-haiku-4-5-20251001",
  attempt: 1,
  latencyMs: 812.4,
  outcome: "success",
};

function lastAttributes(): Record<string, unknown> {
  const call = loggerInfo.mock.calls.at(-1);
  expect(call?.[0]).toBe(AI_USAGE_MESSAGE);
  return call?.[1] as Record<string, unknown>;
}

describe("recordAiUsage", () => {
  beforeEach(() => {
    loggerInfo.mockReset();
  });

  it("sends one structured log with the required fields", () => {
    recordAiUsage(BASE);

    expect(loggerInfo).toHaveBeenCalledTimes(1);
    expect(lastAttributes()).toEqual({
      feature: "weekly_summary",
      provider: "anthropic",
      model: "claude-haiku-4-5-20251001",
      attempt: 1,
      latency_ms: 812,
      outcome: "success",
    });
  });

  it("adds token counts, stop reason and error details when given", () => {
    recordAiUsage({
      ...BASE,
      outcome: "error",
      inputTokens: 120,
      outputTokens: 0,
      stopReason: "max_tokens",
      errorStatus: 529,
      errorKind: "http",
    });

    expect(lastAttributes()).toMatchObject({
      input_tokens: 120,
      output_tokens: 0,
      stop_reason: "max_tokens",
      error_status: 529,
      error_kind: "http",
    });
  });

  it("leaves out optional fields that are missing or not real counts", () => {
    recordAiUsage({
      ...BASE,
      inputTokens: undefined,
      outputTokens: Number.NaN,
      stopReason: "",
      errorStatus: -1,
    });

    const attributes = lastAttributes();
    expect(attributes).not.toHaveProperty("input_tokens");
    expect(attributes).not.toHaveProperty("output_tokens");
    expect(attributes).not.toHaveProperty("stop_reason");
    expect(attributes).not.toHaveProperty("error_status");
    expect(attributes).not.toHaveProperty("error_kind");
  });

  it("falls back to safe values for a missing model or a bad latency", () => {
    recordAiUsage({ ...BASE, model: "", latencyMs: -5 });

    expect(lastAttributes()).toMatchObject({ model: "unknown", latency_ms: 0 });
  });

  it("never throws, even when the logger does", () => {
    loggerInfo.mockImplementation(() => {
      throw new Error("Sentry is down");
    });

    expect(() => recordAiUsage(BASE)).not.toThrow();
  });
});

describe("classifyAiError", () => {
  it("reads an HTTP status as an http error", () => {
    expect(
      classifyAiError(sdk.APIError.generate(429, {}, "err", new Headers()))
    ).toEqual({ errorKind: "http", errorStatus: 429 });
    expect(
      classifyAiError(Object.assign(new Error("x"), { status: 503 }))
    ).toEqual({ errorKind: "http", errorStatus: 503 });
  });

  it("reads a connection error (status set but undefined) as network", () => {
    expect(
      classifyAiError(new sdk.APIConnectionError({ message: "fetch failed" }))
    ).toEqual({ errorKind: "network" });
  });

  it("reads AbortError and TimeoutError as timeouts", () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";

    expect(classifyAiError(abort)).toEqual({ errorKind: "timeout" });
    expect(classifyAiError(timeout)).toEqual({ errorKind: "timeout" });
  });

  it("calls anything else unknown, without reading its message", () => {
    expect(classifyAiError(new TypeError("x is undefined"))).toEqual({
      errorKind: "unknown",
    });
    expect(classifyAiError("not an error")).toEqual({ errorKind: "unknown" });
  });
});
