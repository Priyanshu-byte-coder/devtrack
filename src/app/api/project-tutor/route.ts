import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { extractJson } from "@/lib/llm-json";
import { NextRequest, NextResponse } from "next/server";
import { groqChatCompletion } from "@/lib/groq";
import { readGroqText } from "@/lib/groq-response";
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

const DEFAULT_INTERVIEW_QUESTIONS = {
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
} as const;

function parseInterviewQuestions(raw: string) {
  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed || Array.isArray(parsed)) return null;

  const cleanList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .filter((item): item is string => typeof item === "string")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const easy = cleanList(parsed.easy);
  const medium = cleanList(parsed.medium);
  const advanced = cleanList(parsed.advanced);
  if (!easy.length || !medium.length || !advanced.length) return null;

  return { easy, medium, advanced };
}

async function callGroq(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return "AI insights unavailable — GROQ_API_KEY not configured.";

  const res = await groqChatCompletion(
    {
      messages: [{ role: "user", content: prompt }],
      max_tokens: 1024,
      temperature: 0.7,
    },
    { signal: AbortSignal.timeout(15_000) }
  );

  if (!res.ok) throw new Error("Groq API error");
  // A cut-off questions reply stays invalid JSON, so that action still falls
  // back to its default questions.
  return (
    readGroqText(await res.json(), "project-tutor") || "No response generated."
  );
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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { repoUrl, action, question } = body as Record<string, unknown>;

  if (repoUrl === undefined || repoUrl === null || repoUrl === "") {
    return NextResponse.json({ error: "repo URL required" }, { status: 400 });
  }
  if (typeof repoUrl !== "string") {
    return NextResponse.json({ error: "Invalid GitHub URL" }, { status: 400 });
  }

  if (action !== "analyze" && action !== "questions" && action !== "chat") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  if (action === "chat" && (typeof question !== "string" || !question.trim())) {
    return NextResponse.json(
      { error: "Question is required" },
      { status: 400 }
    );
  }

  try {
    const match = repoUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (!match)
      return NextResponse.json(
        { error: "Invalid GitHub URL" },
        { status: 400 }
      );

    const [, owner, rawRepo] = match;
    const repo = rawRepo.split(/[?#]/)[0].replace(/\.git$/, "");
    // Validate owner and repo are valid GitHub identifiers to prevent path traversal
    const githubIdentifier =
      /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,97}[a-zA-Z0-9])?$/;
    if (!githubIdentifier.test(owner) || !githubIdentifier.test(repo))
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
Stars: ${repoData.stargazers_count ?? 0}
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

      const analysis = await callGroq(prompt);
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

      const raw = await callGroq(prompt);
      const questions = parseInterviewQuestions(raw);
      return NextResponse.json({
        questions: questions ?? DEFAULT_INTERVIEW_QUESTIONS,
      });
    }

    if (action === "chat") {
      const studentQuestion =
        typeof question === "string" ? question.trim() : "";
      const prompt = `You are an AI tutor helping a student prepare for technical interviews about their project.

Project context:
${context}

Student question: ${studentQuestion}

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
