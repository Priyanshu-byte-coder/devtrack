/**
 * Replays how people actually use the AI features and counts Groq calls.
 *
 * Before the input-keyed cache every request below reached Groq: Project
 * Tutor had no cache at all, and Mentor/Personality called again whenever
 * their 24h row expired. The numbers asserted here are the calls made now;
 * the comment on each test gives the count the same replay produced before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  groq: vi.fn(),
  githubRequest: vi.fn(),
  metrics: vi.fn(),
  quota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: () => true,
  upstashRateLimitFixedWindow: async () => ({ allowed: true }),
  upstashRateLimitRefund: async () => {},
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async (githubId: string) => ({ id: `user-${githubId}` }),
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
// The 24h row is always expired here: that's the moment the old code paid
// for a new answer even when nothing had changed.
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "order", "limit"])
    chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.upsert = async () => ({ error: null });
  return { supabaseAdmin: { from: () => chain } };
});

import { POST as tutor } from "@/app/api/project-tutor/route";
import { GET as personality } from "@/app/api/personality/route";
import { GET as mentor } from "@/app/api/ai-insights/route";

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

// ── fake GitHub ─────────────────────────────────────────────────────────────

type Repo = {
  stars: number;
  readme: string;
  description: string;
};
let repos: Record<string, Repo>;

const json = (data: unknown) =>
  new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
  });

mocks.githubRequest.mockImplementation(async (url: string) => {
  const [, owner, name, rest] =
    url.match(/repos\/([^/]+)\/([^/]+)(?:\/(\w+))?$/) ?? [];
  const repo = repos[`${owner}/${name}`];
  if (rest === "readme")
    return json({ content: Buffer.from(repo.readme).toString("base64") });
  if (rest === "languages") return json({ TypeScript: 1000 });
  return json({
    name,
    description: repo.description,
    topics: [],
    stargazers_count: repo.stars,
    // The Tutor only reads public repos (it 404s anything else first).
    private: false,
    visibility: "public",
  });
});

// ── fake Groq ───────────────────────────────────────────────────────────────

const QUESTIONS = JSON.stringify({
  easy: ["a", "b", "c"],
  medium: ["d", "e", "f"],
  advanced: ["g", "h", "i"],
});
const REPORT = JSON.stringify({
  archetype: "The Night Owl",
  tagline: "t",
  description: "d",
  strengths: ["s"],
  funFact: "f",
});
let delayMs = 0;

mocks.groq.mockImplementation(
  async (req: { messages: { content: string }[] }) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const prompt = req.messages.map((m) => m.content).join("\n");
    const content = prompt.includes("3 easy questions")
      ? QUESTIONS
      : prompt.includes("archetype")
        ? REPORT
        : "An answer.";
    return json({ choices: [{ message: { content } }] });
  }
);

const groqCalls = () => mocks.groq.mock.calls.length;

// ── players ─────────────────────────────────────────────────────────────────

function as(login: string) {
  mocks.session.mockResolvedValue({
    githubId: login,
    githubLogin: login,
    accessToken: `token-${login}`,
    user: { email: `${login}@example.com` },
  });
}

/** What the Tutor page does when you open a repo: analysis + questions. */
async function openRepo(login: string, repo: string, language = "en") {
  as(login);
  const post = (action: string) =>
    tutor(
      new NextRequest("http://localhost/api/project-tutor", {
        method: "POST",
        headers: { "accept-language": language },
        body: JSON.stringify({
          repoUrl: `https://github.com/${repo}`,
          action,
        }),
      })
    );
  const [analysis, questions] = await Promise.all([
    post("analyze"),
    post("questions"),
  ]);
  expect(analysis.status).toBe(200);
  expect(questions.status).toBe(200);
  return {
    analysis: (await analysis.json()).analysis,
    questions: (await questions.json()).questions,
  };
}

let metricsNow: unknown[];
const visit = (
  route: (req: Request) => Promise<Response>,
  path: string,
  language = "en"
) =>
  route(
    new Request(`http://localhost${path}`, {
      headers: {
        cookie: "next-auth.session-token=tok",
        "accept-language": language,
      },
    })
  );

/** A reply the model stopped writing because it hit max_tokens. */
const cutOff = (content: string) =>
  json({ choices: [{ message: { content }, finish_reason: "length" }] });

beforeEach(() => {
  globalThis.metricsMemoryCache?.clear();
  mocks.groq.mockClear();
  mocks.quota.mockReset().mockResolvedValue(null);
  vi.stubEnv("GROQ_API_KEY", "test-key");
  delayMs = 0;
  repos = {
    "acme/popular": {
      stars: 230_051,
      readme: "# Popular",
      description: "A popular library",
    },
  };
  metricsNow = [
    {
      data: { "2026-12-01": 3, "2026-12-02": 2, "2026-12-03": 5 },
      timeBlocks: { night: 10 },
    },
    { open: 1, merged: 4, avgReviewHours: 24 },
    { current: 2, longest: 9, totalActiveDays: 2 },
    { repos: [{ name: "devtrack", commits: 5 }] },
  ];
  mocks.metrics.mockImplementation(async () => metricsNow);
});

// ── Project Tutor ───────────────────────────────────────────────────────────

describe("Project Tutor", () => {
  it("reopening the same public repo costs nothing after the first time (before: 6 calls)", async () => {
    const first = await openRepo("alice", "acme/popular");
    await openRepo("alice", "acme/popular");
    const third = await openRepo("alice", "acme/popular");

    expect(groqCalls()).toBe(2);
    expect(third).toEqual(first);
    // A stored answer costs no model call, so it uses no AI quota either.
    expect(mocks.quota).toHaveBeenCalledTimes(2);
  });

  it("five players on the same public repo share one answer (before: 10 calls)", async () => {
    for (const login of ["a", "b", "c", "d", "e"])
      await openRepo(login, "acme/popular");

    expect(groqCalls()).toBe(2);
  });

  it("two tabs opening a repo at once make one call per action (before: 4 calls)", async () => {
    delayMs = 20;
    await Promise.all([
      openRepo("alice", "acme/popular"),
      openRepo("alice", "acme/popular"),
    ]);

    expect(groqCalls()).toBe(2);
  });

  it("a new star doesn't miss the cache, an edited README does (before: 6 calls)", async () => {
    await openRepo("alice", "acme/popular");
    repos["acme/popular"].stars = 230_099; // still ~230,000
    await openRepo("bob", "acme/popular");
    expect(groqCalls()).toBe(2);

    repos["acme/popular"].readme = "# Popular v2";
    await openRepo("carol", "acme/popular");
    expect(groqCalls()).toBe(4);
  });

  it("each language keeps its own answers", async () => {
    await openRepo("alice", "acme/popular", "en");
    await openRepo("bob", "acme/popular", "hi");
    await openRepo("carol", "acme/popular", "en");

    expect(groqCalls()).toBe(4);
  });

  it("unusable output is not stored, so the next open asks again", async () => {
    mocks.groq.mockImplementationOnce(async () =>
      json({ choices: [{ message: { content: "not json" } }] })
    );
    as("alice");
    const res = await tutor(
      new NextRequest("http://localhost/api/project-tutor", {
        method: "POST",
        body: JSON.stringify({
          repoUrl: "https://github.com/acme/popular",
          action: "questions",
        }),
      })
    );
    // Falls back to the repo's own fallback questions, as before.
    const fallback = (await res.json()).questions;
    expect(fallback.easy).toHaveLength(3);
    expect(fallback).not.toEqual(JSON.parse(QUESTIONS));

    const { questions } = await openRepo("alice", "acme/popular");
    expect(questions).toEqual(JSON.parse(QUESTIONS));
    expect(groqCalls()).toBe(3);
  });

  it("two tabs sharing a cut-off reply both see it, and neither stores it", async () => {
    delayMs = 20;
    mocks.groq.mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return cutOff("A solid library. It also has");
    });
    as("alice");
    const analyze = () =>
      tutor(
        new NextRequest("http://localhost/api/project-tutor", {
          method: "POST",
          body: JSON.stringify({
            repoUrl: "https://github.com/acme/popular",
            action: "analyze",
          }),
        })
      ).then((r) => r.json());
    const [a, b] = await Promise.all([analyze(), analyze()]);
    expect(a.analysis).toBe("A solid library.");
    expect(b.analysis).toBe("A solid library.");
    expect(groqCalls()).toBe(1);

    const { analysis } = await openRepo("bob", "acme/popular");
    expect(analysis).toBe("An answer.");
  });

  it("a reply cut off at max_tokens is shown once but never stored", async () => {
    mocks.groq.mockImplementationOnce(async () =>
      cutOff("A solid library. It also has")
    );
    as("alice");
    const res = await tutor(
      new NextRequest("http://localhost/api/project-tutor", {
        method: "POST",
        body: JSON.stringify({
          repoUrl: "https://github.com/acme/popular",
          action: "analyze",
        }),
      })
    );
    // Trimmed to whole sentences, as before.
    expect((await res.json()).analysis).toBe("A solid library.");

    const { analysis } = await openRepo("bob", "acme/popular");
    expect(analysis).toBe("An answer.");
    expect(groqCalls()).toBe(3);
  });
});

// ── Personality report ──────────────────────────────────────────────────────

describe("Personality report", () => {
  it("unchanged numbers reuse the report; Regenerate and new data pay (before: 5 calls)", async () => {
    as("dana");
    for (let day = 0; day < 3; day++) {
      const body = await (await visit(personality, "/api/personality")).json();
      expect(body.data.source).toBe("ai");
    }
    expect(groqCalls()).toBe(1);
    // A stored report uses no AI quota; only the visit that called did.
    expect(mocks.quota).toHaveBeenCalledTimes(1);

    await visit(personality, "/api/personality?refresh=true");
    expect(groqCalls()).toBe(2);

    metricsNow[2] = { current: 3, longest: 9, totalActiveDays: 3 };
    await visit(personality, "/api/personality");
    expect(groqCalls()).toBe(3);
  });

  it("a refused quota returns 429 without a call or cached fallback", async () => {
    as("max");
    mocks.quota.mockResolvedValueOnce(
      Response.json({ error: "quota" }, {
        status: 429,
        headers: { "Retry-After": "120" },
      })
    );
    const refused = await visit(personality, "/api/personality");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("120");
    expect(await refused.json()).toEqual({ error: "quota" });
    expect(groqCalls()).toBe(0);

    const next = await (await visit(personality, "/api/personality")).json();
    expect(next.data.source).toBe("ai");
    expect(groqCalls()).toBe(1);
  });

  it("a cut-off report is never stored", async () => {
    as("ivy");
    mocks.groq.mockImplementationOnce(async () =>
      cutOff('{"archetype": "The Night')
    );
    const first = await (await visit(personality, "/api/personality")).json();
    expect(first.data.source).toBe("fallback");

    const second = await (await visit(personality, "/api/personality")).json();
    expect(second.data.source).toBe("ai");
    expect(groqCalls()).toBe(2);
  });

  it("each language keeps its own report", async () => {
    as("jo");
    await visit(personality, "/api/personality", "en");
    await visit(personality, "/api/personality", "hi");
    await visit(personality, "/api/personality", "en");

    expect(groqCalls()).toBe(2);
  });

  it("never shares a report between players with the same numbers", async () => {
    as("erin");
    await visit(personality, "/api/personality");
    as("frank");
    await visit(personality, "/api/personality");

    expect(groqCalls()).toBe(2);
  });
});

// ── AI Mentor ───────────────────────────────────────────────────────────────

describe("AI Mentor weekly summary", () => {
  it("unchanged numbers cost no Groq call and no AI quota (before: 3 calls, 3 quota)", async () => {
    as("gina");
    for (let day = 0; day < 3; day++) {
      const res = await visit(mentor, "/api/ai-insights?type=weekly_summary");
      expect((await res.json()).data.aiSummary).toBe("An answer.");
    }

    expect(groqCalls()).toBe(1);
    expect(mocks.quota).toHaveBeenCalledTimes(1);
  });

  it("a failed Groq call is not stored", async () => {
    as("hank");
    mocks.groq.mockImplementationOnce(
      async () => new Response("overloaded", { status: 503 })
    );
    const first = await visit(mentor, "/api/ai-insights?type=weekly_summary");
    expect((await first.json()).data.aiSummary).toBeNull();

    const second = await visit(mentor, "/api/ai-insights?type=weekly_summary");
    expect((await second.json()).data.aiSummary).toBe("An answer.");
    expect(groqCalls()).toBe(2);
  });

  it("a refused quota falls back to the rule-based summary with no call", async () => {
    as("noa");
    mocks.quota.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "quota" }), { status: 429 })
    );
    const res = await visit(mentor, "/api/ai-insights?type=weekly_summary");
    expect(res.status).toBe(200);
    expect((await res.json()).data.aiSummary).toBeNull();
    expect(groqCalls()).toBe(0);
  });

  it("a summary cut off at max_tokens is shown once but never stored", async () => {
    as("kai");
    mocks.groq.mockImplementationOnce(async () =>
      cutOff("Great week. You shipped")
    );
    const first = await visit(mentor, "/api/ai-insights?type=weekly_summary");
    // Trimmed to whole sentences, as before.
    expect((await first.json()).data.aiSummary).toBe("Great week.");

    const second = await visit(mentor, "/api/ai-insights?type=weekly_summary");
    expect((await second.json()).data.aiSummary).toBe("An answer.");
    expect(groqCalls()).toBe(2);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("a summary cut off at max_tokens is cached briefly in scoped metrics-cache for 10 minutes before retrying", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    as("mia");
    mocks.groq.mockImplementationOnce(async () =>
      cutOff("Great week. You shipped")
    );
    const path = "/api/ai-insights?type=weekly_summary&accountId=combined";
    const first = await (await visit(mentor, path)).json();
    expect(first.cached).toBe(false);
    expect(first.data.aiSummary).toBe("Great week.");
    expect(groqCalls()).toBe(1);

    const reused = await (await visit(mentor, path)).json();
    expect(reused.cached).toBe(true);
    expect(reused.data.aiSummary).toBe("Great week.");
    expect(groqCalls()).toBe(1);

    vi.advanceTimersByTime(10 * 60 * 1000 + 1);
    const second = await (await visit(mentor, path)).json();
    expect(second.cached).toBe(false);
    expect(second.data.aiSummary).toBe("An answer.");
    expect(groqCalls()).toBe(2);

    const third = await (await visit(mentor, path)).json();
    expect(third.cached).toBe(true);
    expect(third.data.aiSummary).toBe("An answer.");
    expect(groqCalls()).toBe(2);
  });

  it("each language keeps its own summary", async () => {
    as("lee");
    const path = "/api/ai-insights?type=weekly_summary";
    await visit(mentor, path, "en");
    await visit(mentor, path, "hi");
    await visit(mentor, path, "en");

    expect(groqCalls()).toBe(2);
  });
});
