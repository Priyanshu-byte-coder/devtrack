import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Uses the real @/lib/ai-quota module (in-memory buckets, no Redis) so these
// tests verify the user's remaining hourly quota after each outcome.
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  generate: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return { generateContent: mocks.generate };
    }
  },
}));

const USER_LIMIT = 10;

let seq = 0;
let githubId = "";

async function unitsLeft(): Promise<number> {
  const { checkAiQuota } = await import("@/lib/ai-quota");
  let left = 0;
  while (left <= USER_LIMIT && (await checkAiQuota(githubId)) === null) left++;
  return left;
}

async function roast(mode: "roast" | "hype" = "roast") {
  const { POST } = await import("@/app/api/ai/roast/route");
  return POST(
    new Request("http://localhost/api/ai/roast", {
      method: "POST",
      body: JSON.stringify({ mode, stats: { commits: 5 } }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  seq += 1;
  githubId = `roast-gh-${seq}`;
  mocks.session.mockResolvedValue({ githubId });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/ai/roast - AI quota refund", () => {
  it("refunds the unit when Gemini throws an error", async () => {
    mocks.generate.mockRejectedValueOnce(new Error("503 Service Unavailable"));

    expect((await roast()).status).toBe(500);
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it("refunds the unit when the Gemini call times out", async () => {
    mocks.generate.mockRejectedValueOnce(
      new DOMException("timed out", "TimeoutError")
    );

    expect((await roast()).status).toBe(500);
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it("refunds the unit when Gemini returns no candidates", async () => {
    mocks.generate.mockResolvedValueOnce({
      response: { candidates: [], text: vi.fn() },
    });

    expect((await roast()).status).toBe(502);
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it("refunds the unit when Gemini returns an empty STOP reply", async () => {
    mocks.generate.mockResolvedValueOnce({
      response: { candidates: [{ finishReason: "STOP" }], text: () => " \n\t" },
    });

    expect((await roast()).status).toBe(502);
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it("lets a user succeed after repeated provider failures during an outage", async () => {
    mocks.generate.mockRejectedValue(new Error("upstream outage"));
    for (let i = 0; i < USER_LIMIT; i++) {
      expect((await roast()).status).toBe(500);
    }

    mocks.generate.mockResolvedValueOnce({
      response: {
        candidates: [{ finishReason: "STOP" }],
        text: () => "Back online.",
      },
    });
    const recovered = await roast("hype");

    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toEqual({ message: "Back online." });
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it("keeps the charge on a successful reply", async () => {
    mocks.generate.mockResolvedValueOnce({
      response: {
        candidates: [{ finishReason: "STOP" }],
        text: () => "Ship more tests.",
      },
    });

    expect((await roast()).status).toBe(200);
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it.each([
    {
      label: "prompt feedback block",
      metadata: {
        promptFeedback: { blockReason: "SAFETY" },
        candidates: [],
      },
    },
    {
      label: "SAFETY finishReason",
      metadata: { candidates: [{ finishReason: "SAFETY" }] },
    },
  ])("keeps the charge on a 422 $label", async ({ metadata }) => {
    mocks.generate.mockResolvedValueOnce({
      response: { ...metadata, text: vi.fn() },
    });

    expect((await roast()).status).toBe(422);
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it.each([
    { label: "MAX_TOKENS", candidates: [{ finishReason: "MAX_TOKENS" }] },
    { label: "OTHER", candidates: [{ finishReason: "OTHER" }] },
    { label: "missing finishReason", candidates: [{}] },
  ])(
    "keeps the charge on a 502 incomplete candidate ($label)",
    async ({ candidates }) => {
      mocks.generate.mockResolvedValueOnce({
        response: { candidates, text: vi.fn() },
      });

      expect((await roast()).status).toBe(502);
      expect(await unitsLeft()).toBe(USER_LIMIT - 1);
    }
  );

  it("does not refund when the quota check already refused the request", async () => {
    const { checkAiQuota } = await import("@/lib/ai-quota");
    expect(await checkAiQuota(githubId, USER_LIMIT)).toBeNull();

    expect((await roast()).status).toBe(429);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(await unitsLeft()).toBe(0);
  });
});
