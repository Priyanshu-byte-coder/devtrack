import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

// The quota module is the real one (in-memory buckets, no Redis), so these
// tests check what a user has left, not just which functions were called.
const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  upsert: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  return {
    supabaseAdmin: {
      from: () => ({ select: () => chain, upsert: mocks.upsert }),
    },
  };
});

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

const USER_LIMIT = 10;
const ROLE = "Full Stack Developer";

const ANALYSIS: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 5,
      },
    ],
    frameworks: [],
    tools: [],
  },
  domains: [{ domain: "FullStack", score: 80, evidence: ["owner/demo"] }],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "demo",
      nameWithOwner: "owner/demo",
      url: "https://github.com/owner/demo",
      description: "A sample project",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "medium",
      prsMerged: 3,
      totalAdditions: 350,
      totalDeletions: 40,
      relevanceByRole: { [ROLE]: 90 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 3,
    totalCommits: 12,
    totalAdditions: 350,
    totalDeletions: 40,
    totalReposContributed: 1,
    totalIssues: 2,
    totalReviews: 1,
    avgPRSize: 130,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-11-29T10:00:00.000Z",
};

const PERSONALITY_REPORT = JSON.stringify({
  archetype: "The Test Pilot",
  tagline: "Ships on Fridays.",
  description: "A description.",
  strengths: ["a", "b", "c"],
  funFact: "A fact.",
});

const reply = (content: string, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

/** The three ways Groq can fail to answer. */
const OUTAGES: Array<[string, () => Promise<Response>, boolean]> = [
  [
    "answers with an error",
    async () => new Response("down", { status: 503 }),
    false,
  ],
  [
    "times out",
    async () => {
      throw new DOMException("timed out", "TimeoutError");
    },
    true,
  ],
  ["returns an empty reply", async () => reply("   "), false],
];

let n = 0;
let githubId = "";

/** Units left in this user's hourly AI quota. Uses them up, so call it last. */
async function unitsLeft(): Promise<number> {
  const { checkAiQuota } = await import("@/lib/ai-quota");
  let left = 0;
  while (left <= USER_LIMIT && (await checkAiQuota(githubId)) === null) left++;
  return left;
}

async function personality() {
  const { GET } = await import("@/app/api/personality/route");
  return GET(new Request("http://localhost/api/personality?refresh=true"));
}

async function tutor(action: "analyze" | "questions" | "chat") {
  const { POST } = await import("@/app/api/project-tutor/route");
  const { NextRequest } = await import("next/server");
  return POST(
    new NextRequest("http://localhost/api/project-tutor", {
      method: "POST",
      body: JSON.stringify({
        repoUrl: "https://github.com/acme/demo",
        action,
        question: action === "chat" ? "What does it do?" : undefined,
      }),
    })
  );
}

async function resume(analysis: ContributionClassification = ANALYSIS) {
  const { POST } = await import("@/app/api/cv/generate/route");
  return POST(
    new Request("http://localhost/api/cv/generate", {
      method: "POST",
      body: JSON.stringify({ role: ROLE, analysis }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // A fresh quota module per test, so the shared global bucket starts empty.
  vi.resetModules();
  globalThis.metricsMemoryCache?.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("GROQ_API_KEY", "test-key");
  n += 1;
  githubId = `gh-${n}`;
  mocks.getServerSession.mockResolvedValue({
    githubId,
    githubLogin: "alice",
    accessToken: "token",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: `refund-user-${n}` });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.metrics.mockResolvedValue([
    { data: { "2026-11-01": 3, "2026-11-02": 4, "2026-11-03": 3 } },
    { open: 0, merged: 2, avgReviewHours: 10 },
    { current: 1, longest: 4, totalActiveDays: 10 },
    { repos: [{ name: "me/repo", commits: 3 }] },
  ]);
  mocks.githubRequest.mockImplementation(async (url: string) =>
    url === "https://api.github.com/repos/acme/demo"
      ? Response.json({
          name: "demo",
          description: "Demo",
          topics: [],
          stargazers_count: 12,
          private: false,
          visibility: "public",
          default_branch: "main",
        })
      : url.endsWith("/languages")
        ? Response.json({ TypeScript: 1000 })
        : new Response(null, { status: 404 })
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(OUTAGES)("when Groq %s", (_label, outage, isTimeout) => {
  beforeEach(() => {
    mocks.groq.mockImplementation(outage);
  });

  it("the personality report costs no AI quota", async () => {
    const body = await (await personality()).json();

    expect(body.data.source).toBe("fallback");
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it.each(["analyze", "chat"] as const)(
    "a Project Tutor %s request costs no AI quota",
    async (action) => {
      expect((await tutor(action)).status).toBe(isTimeout ? 504 : 503);
      expect(await unitsLeft()).toBe(USER_LIMIT);
    }
  );

  it("Project Tutor's fallback questions cost no AI quota", async () => {
    const body = await (await tutor("questions")).json();

    expect(body.questions).toBeTruthy();
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });

  it("a template resume gives back all four units", async () => {
    const body = await (await resume()).json();

    expect(body.content.source).toBe("fallback");
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });
});

describe("when Groq answers", () => {
  it("a personality report costs one unit", async () => {
    mocks.groq.mockImplementation(async () => reply(PERSONALITY_REPORT));
    const body = await (await personality()).json();

    expect(body.data.source).toBe("ai");
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it("a personality reply that can't be used still costs one unit", async () => {
    mocks.groq.mockImplementation(async () => reply('{"archetype":', "length"));
    const body = await (await personality()).json();

    expect(body.data.source).toBe("fallback");
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it.each(["analyze", "questions", "chat"] as const)(
    "a Project Tutor %s request costs one unit",
    async (action) => {
      mocks.groq.mockImplementation(async () => reply("A demo app."));

      expect((await tutor(action)).status).toBe(200);
      expect(await unitsLeft()).toBe(USER_LIMIT - 1);
    }
  );

  it("a resume costs four units, even when the answers are rejected", async () => {
    mocks.groq.mockImplementation(async () => reply("not json"));
    await resume();

    expect(mocks.groq).toHaveBeenCalledTimes(4);
    expect(await unitsLeft()).toBe(USER_LIMIT - 4);
  });
});

describe("AI resume with some calls unanswered", () => {
  it("gives back only the calls Groq didn't answer", async () => {
    mocks.groq
      .mockImplementationOnce(async () => reply("not json"))
      .mockImplementation(async () => new Response("down", { status: 503 }));
    await resume();

    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it("gives back the units of sections that need no call", async () => {
    mocks.groq.mockImplementation(async () => reply("not json"));
    await resume({
      ...ANALYSIS,
      repositoryAnalyses: [],
      techStack: { languages: [], frameworks: [], tools: [] },
    });

    expect(mocks.groq).toHaveBeenCalledTimes(2);
    expect(await unitsLeft()).toBe(USER_LIMIT - 2);
  });
});

describe("identical requests that share one Groq call", () => {
  it("cost one unit between them", async () => {
    mocks.groq.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return reply("A demo app.");
    });
    const [a, b] = await Promise.all([tutor("analyze"), tutor("analyze")]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect(mocks.groq).toHaveBeenCalledTimes(1);
    expect(await unitsLeft()).toBe(USER_LIMIT - 1);
  });

  it("refunds once when the shared Groq call fails", async () => {
    mocks.groq.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return new Response("down", { status: 503 });
    });

    const [first, second] = await Promise.all([
      tutor("analyze"),
      tutor("analyze"),
    ]);

    expect([first.status, second.status]).toEqual([503, 503]);
    expect(mocks.groq).toHaveBeenCalledTimes(1);
    expect(await unitsLeft()).toBe(USER_LIMIT);
  });
});

describe("after an outage", () => {
  it("the user can still generate a resume once Groq is back", async () => {
    mocks.groq.mockImplementation(
      async () => new Response("down", { status: 503 })
    );
    await resume();
    await resume();

    mocks.groq.mockClear();
    mocks.groq.mockImplementation(async () => reply("not json"));
    await resume();

    // Before refunds the two failures had spent 8 of 10 units, so this third
    // resume was refused its four calls and never reached Groq.
    expect(mocks.groq).toHaveBeenCalledTimes(4);
  });
});

describe("when the quota check refuses", () => {
  it("nothing is given back, since nothing was charged", async () => {
    const { checkAiQuota } = await import("@/lib/ai-quota");
    expect(await checkAiQuota(githubId, USER_LIMIT)).toBeNull();

    await personality();
    expect((await tutor("analyze")).status).toBe(429);
    expect((await tutor("chat")).status).toBe(429);
    await resume();

    expect(mocks.groq).not.toHaveBeenCalled();
    expect(await unitsLeft()).toBe(0);
  });
});
