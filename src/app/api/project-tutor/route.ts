import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextRequest, NextResponse } from "next/server";
import { groqChatCompletion } from "@/lib/groq";
import { aiCacheKey, getOrGenerate } from "@/lib/ai-cache";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";

const TUTOR_LIMIT = 20;
const TUTOR_WINDOW_SECONDS = 60 * 60; // 1 hour

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: TUTOR_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

const NO_RESPONSE = "No response generated.";
const TUTOR_PARAMS = { max_tokens: 1024, temperature: 0.7 } as const;

type TutorQuestions = Record<"easy" | "medium" | "advanced", string[]>;

const FALLBACK_QUESTIONS: TutorQuestions = {
  easy: [
    "What is the main purpose of this project?",
    "What technologies did you use?",
    "How do you run this project locally?",
  ],
  medium: [
    "How did you structure your codebase?",
    "What was the most challenging part?",
    "How did you handle errors?",
  ],
  advanced: [
    "How would you scale this?",
    "What would you do differently?",
    "How would you add authentication?",
  ],
};

async function callGroq(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return "AI insights unavailable — GROQ_API_KEY not configured.";

  const res = await groqChatCompletion({
    messages: [{ role: "user", content: prompt }],
    ...TUTOR_PARAMS,
  });

  if (!res.ok) throw new Error("Groq API error");
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? NO_RESPONSE;
}

/**
 * Analysis and interview questions depend only on the repository, so for a
 * public repo every player shares one stored answer: opening it again, or
 * opening a repo someone else already opened, costs no Groq call. The key is
 * the exact request, so an edited README or description gets a fresh answer.
 * Safe to share because fetchRepoData only lets public repos through. `parse`
 * returns null for output that must not be reused, which is then neither
 * stored nor returned.
 */
async function repoAnswer<T>(
  feature: string,
  prompt: string,
  parse: (raw: string) => T | null
): Promise<T | null> {
  if (!process.env.GROQ_API_KEY) return parse(await callGroq(prompt));
  const { value } = await getOrGenerate({
    key: aiCacheKey(feature, { ...TUTOR_PARAMS, prompt }),
    generate: async () => parse(await callGroq(prompt)),
  });
  return value;
}

/**
 * Stars move every few minutes on a popular repo, which would make every
 * request a new key. Two significant figures (230,051 → 230,000) tells the
 * model the same thing.
 */
function roughStars(stars: unknown): number {
  const n = typeof stars === "number" && Number.isFinite(stars) ? stars : 0;
  return n < 100 ? n : Number(n.toPrecision(2));
}

function parseQuestions(raw: string): TutorQuestions | null {
  try {
    const parsed = JSON.parse(raw.replace(/```json|```/g, "").trim());
    const levels = ["easy", "medium", "advanced"] as const;
    if (
      !parsed ||
      !levels.every(
        (level) =>
          Array.isArray(parsed[level]) &&
          parsed[level].length > 0 &&
          parsed[level].every((q: unknown) => typeof q === "string")
      )
    ) {
      return null;
    }
    return {
      easy: parsed.easy,
      medium: parsed.medium,
      advanced: parsed.advanced,
    };
  } catch {
    return null;
  }
}

/** The caller's GitHub token no longer works: they need to sign in again. */
class GitHubSessionExpiredError extends Error {}

/**
 * The repository's metadata, README excerpt and languages, or null unless it
 * is public. Read with the caller's own GitHub token: the server's
 * GITHUB_TOKEN can read repositories the caller can't, and anyone signed in
 * could then ask the tutor to repeat a private README. Public only, even when
 * the caller can read a private one: the README goes to a third-party model.
 */
async function fetchRepoData(owner: string, repo: string, token: string) {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    Authorization: `Bearer ${token}`,
  };

  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);
  const base = `https://api.github.com/repos/${safeOwner}/${safeRepo}`;

  // Without the repository there is nothing to analyse, and asking the model
  // anyway would pay for an invented overview.
  const repoRes = await githubRequest(base, { headers });
  if (repoRes.status === 401) throw new GitHubSessionExpiredError();
  if (repoRes.status >= 500)
    throw new Error(`GitHub repository fetch failed: ${repoRes.status}`);
  if (!repoRes.ok) return null;
  const repoData = await repoRes.json();
  // "internal" (enterprise) repositories report private: false, so
  // visibility has to say public too.
  if (repoData?.private !== false || repoData?.visibility !== "public")
    return null;

  const [readmeRes, languagesRes] = await Promise.all([
    githubRequest(`${base}/readme`, { headers }),
    githubRequest(`${base}/languages`, { headers }),
  ]);
  const readmeData = readmeRes.ok ? await readmeRes.json() : {};
  const languages = languagesRes.ok ? await languagesRes.json() : {};

  let readmeContent = "";
  if (readmeData.content) {
    readmeContent = Buffer.from(readmeData.content, "base64")
      .toString("utf-8")
      .slice(0, 2000);
  }

  return { repoData, readmeContent, languages };
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Most calls are a paid model request (a missing repository still costs
  // GitHub requests): cap them per player.
  const who = `project-tutor:${session.githubLogin ?? session.user?.email ?? "unknown"}`;
  const limited = getUpstashConfig()
    ? await upstashRateLimitFixedWindow({
        key: who,
        limit: TUTOR_LIMIT,
        windowSeconds: TUTOR_WINDOW_SECONDS,
      }).then((r) =>
        r.allowed ? null : (r.retryAfter ?? TUTOR_WINDOW_SECONDS)
      )
    : (() => {
        const r = memoryLimiter.check(who, TUTOR_LIMIT);
        return r.allowed
          ? null
          : Math.max(r.reset - Math.floor(Date.now() / 1000), 1);
      })();
  if (limited !== null)
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited) } }
    );

  try {
    const { repoUrl, action, question } = await req.json();

    if (!repoUrl)
      return NextResponse.json({ error: "repo URL required" }, { status: 400 });

    const match = repoUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (!match)
      return NextResponse.json(
        { error: "Invalid GitHub URL" },
        { status: 400 }
      );

    const [, owner, repo] = match;
    // Validate owner and repo are valid GitHub identifiers to prevent path traversal
    const githubIdentifier =
      /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,97}[a-zA-Z0-9])?$/;
    if (
      !githubIdentifier.test(owner) ||
      !githubIdentifier.test(repo.replace(/\.git$/, ""))
    )
      return NextResponse.json(
        { error: "Invalid GitHub URL" },
        { status: 400 }
      );
    const found = await fetchRepoData(owner, repo, session.accessToken);
    if (!found)
      return NextResponse.json(
        { error: "Repository not found or not public" },
        { status: 404 }
      );
    const { repoData, readmeContent, languages } = found;

    const techStack = Object.keys(languages).join(", ") || "Unknown";
    const description = repoData.description || "No description";
    const repoName = repoData.name || repo;
    const topics = (repoData.topics || []).join(", ");

    const context = `
Project: ${repoName}
Description: ${description}
Tech Stack: ${techStack}
Topics: ${topics}
Stars: ${roughStars(repoData.stargazers_count)}
README (excerpt): ${readmeContent}
    `.trim();

    if (action === "analyze") {
      const prompt = `You are an expert software engineer helping a student prepare for technical interviews.

Analyze this GitHub project and provide:
1. A brief project summary (2-3 sentences)
2. Key features (3-5 bullet points)
3. Tech stack breakdown and why each technology was likely chosen
4. Potential architectural decisions and tradeoffs
5. Common challenges in this type of project

Project context:
${context}

Format your response with clear headings using markdown.`;

      const analysis =
        (await repoAnswer("tutor-analyze", prompt, (raw) =>
          raw.trim() && raw !== NO_RESPONSE ? raw : null
        )) ?? NO_RESPONSE;
      return NextResponse.json({
        analysis,
        techStack,
        description: repoData.description,
      });
    }

    if (action === "questions") {
      const prompt = `You are a senior software engineer conducting technical interviews.

Generate interview questions for this project at three difficulty levels:

Project context:
${context}

Generate exactly:
- 3 Easy questions (basic understanding, what/why questions)
- 3 Medium questions (implementation details, design decisions)
- 3 Advanced questions (scalability, edge cases, improvements)

Format as JSON:
{
  "easy": ["question1", "question2", "question3"],
  "medium": ["question1", "question2", "question3"],
  "advanced": ["question1", "question2", "question3"]
}

Return ONLY the JSON, no other text.`;

      const questions = await repoAnswer(
        "tutor-questions",
        prompt,
        parseQuestions
      );
      return NextResponse.json({ questions: questions ?? FALLBACK_QUESTIONS });
    }

    if (action === "chat") {
      const prompt = `You are an AI tutor helping a student prepare for technical interviews about their project.

Project context:
${context}

Student question: ${question}

Give a clear, concise answer focused on interview preparation. Keep it under 200 words.`;

      const answer = await callGroq(prompt);
      return NextResponse.json({ answer });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    if (error instanceof GitHubSessionExpiredError)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error("Project tutor error:", error);
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
