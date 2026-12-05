import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { groqChatCompletion } from "@/lib/groq";
import {
  buildFallbackTutorQuestions,
  buildTutorContext,
  fetchTutorRepoContext,
  parseTutorQuestions,
} from "@/lib/project-tutor-context";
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

async function callGroq(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return "AI insights unavailable — GROQ_API_KEY not configured.";

  const res = await groqChatCompletion({
    messages: [{ role: "user", content: prompt }],
    max_tokens: 1024,
    temperature: 0.7,
  });

  if (!res.ok) throw new Error("Groq API error");
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "No response generated.";
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Every call is a paid model request: cap it per player.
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
    const {
      repoData,
      readmeContent,
      languages,
      fileTree,
      keyFiles,
      recentCommits,
    } = await fetchTutorRepoContext(owner, repo);

    const techStack = Object.keys(languages).join(", ") || "Unknown";
    const description = repoData.description || "No description";
    const repoName = repoData.name || repo;

    // Grounded in the real repo: file tree, key source files and recent
    // commits, not just the README excerpt — so the model describes what
    // is actually there instead of inventing architecture.
    const context = buildTutorContext(repoData, readmeContent, languages, {
      fileTree,
      keyFiles,
      recentCommits,
    });

    const groundingRule =
      'Grounding rule: only use files, technologies and facts present in the project context below. Cite the file paths you rely on. If something is not in the provided context, say "not in the provided context" instead of guessing.';

    if (action === "analyze") {
      const prompt = `You are an expert software engineer helping a student prepare for technical interviews.

${groundingRule}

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

${groundingRule}

Generate interview questions for this project at three difficulty levels, based only on the files and technologies in the project context:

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
      let questions = parseTutorQuestions(raw);
      if (!questions) {
        // One repair attempt: ask for the same questions as strict JSON.
        const repairRaw = await callGroq(
          `${prompt}\n\nYour previous reply was not valid JSON in the exact shape { "easy": string[3], "medium": string[3], "advanced": string[3] }. Return ONLY that JSON, no other text.\n\nPrevious reply:\n${raw.slice(0, 1000)}`
        );
        questions = parseTutorQuestions(repairRaw);
      }
      if (!questions) {
        // Never fall back to generic questions unrelated to this repo:
        // derive them from the repo's real name, tech stack and top file.
        questions = buildFallbackTutorQuestions({
          repoName,
          techStack: Object.keys(languages),
          topFile: keyFiles[0]?.path,
        });
      }
      return NextResponse.json({ questions });
    }

    if (action === "chat") {
      const prompt = `You are an AI tutor helping a student prepare for technical interviews about their project.

${groundingRule}

Project context:
${context}

Student question: ${question}

Give a clear, concise answer focused on interview preparation. Keep it under 200 words.`;

      const answer = await callGroq(prompt);
      return NextResponse.json({ answer });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error("Project tutor error:", error);
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
