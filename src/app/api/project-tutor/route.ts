import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextRequest, NextResponse } from "next/server";
import { groqChatCompletion } from "@/lib/groq";
import { readGroqText } from "@/lib/groq-response";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { checkAiQuota } from "@/lib/ai-quota";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import {
  buildRepoContext,
  buildRepoSpecificFallbackQuestions,
  buildTutorMessages,
  isTutorAction,
  MAX_QUESTION_CHARS,
  parseGitHubRepoUrl,
  parseInterviewQuestionsStrict,
  selectKeyFiles,
  type ChatMessage,
  type GroundedCommit,
  type GroundedKeyFile,
} from "@/lib/project-tutor";

const TUTOR_LIMIT = 20;
const TUTOR_WINDOW_SECONDS = 60 * 60; // 1 hour
const MAX_BODY_BYTES = 8 * 1024;
const PROVIDER_TIMEOUT_MS = 25_000;

const TUTOR_UNAVAILABLE = "The tutor is unavailable right now.";
const REPO_NOT_PUBLIC = "Repository not found or not public";

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: TUTOR_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

async function callGroq(
  messages: ChatMessage[],
  maxTokens: number
): Promise<string | null> {
  const res = await groqChatCompletion(
    { messages, max_tokens: maxTokens, temperature: 0.7 },
    { signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) }
  );
  if (!res.ok) throw new Error(`Groq API error ${res.status}`);
  // A reply cut off at max_tokens keeps only its complete sentences; a
  // cut-off questions reply stays invalid JSON, so that action still falls
  // back to its default questions.
  return readGroqText(await res.json(), "project-tutor") || null;
}

/** The caller's GitHub token no longer works: they need to sign in again. */
class GitHubSessionExpiredError extends Error {}

/**
 * A secondary GitHub read (tree, commits, file contents) that must never
 * break the tutor: a failed or non-OK response omits that section instead
 * of failing the request. Only the primary reads (repository, README,
 * languages) fail loudly, so GitHub rate limits keep surfacing as 429s.
 */
async function fetchJsonSafely(
  url: string,
  headers: Record<string, string>
): Promise<unknown | null> {
  try {
    const res = await githubRequest(url, { headers });
    if (!res || !res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

function decodeBase64Content(data: unknown, maxChars: number): string {
  if (!data || typeof data !== "object") return "";
  const content = (data as { content?: unknown }).content;
  if (typeof content !== "string" || !content) return "";
  try {
    return Buffer.from(content.replace(/\s/g, ""), "base64")
      .toString("utf-8")
      .slice(0, maxChars);
  } catch {
    return "";
  }
}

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

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  // Without the repository there is nothing to analyse, and asking the model
  // anyway would pay for an invented overview.
  const repoRes = await githubRequest(base, { headers });
  if (repoRes.status === 401) throw new GitHubSessionExpiredError();
  if (repoRes.status >= 500)
    throw new Error(`GitHub repository fetch failed: ${repoRes.status}`);
  if (!repoRes.ok) return null;
  const repoData = (await repoRes.json()) as {
    private?: unknown;
    visibility?: unknown;
    name?: string;
    description?: string | null;
    topics?: unknown;
    stargazers_count?: number;
    default_branch?: string;
  } | null;
  // "internal" (enterprise) repositories report private: false, so
  // visibility has to say public too.
  if (repoData?.private !== false || repoData?.visibility !== "public")
    return null;

  const [readmeRes, languagesRes] = await Promise.all([
    githubRequest(`${base}/readme`, { headers }),
    githubRequest(`${base}/languages`, { headers }),
  ]);

  const readmeData = readmeRes.ok
    ? ((await readmeRes.json()) as { content?: string })
    : {};
  const languages = languagesRes.ok
    ? ((await languagesRes.json()) as Record<string, number>)
    : {};

  const readme =
    typeof readmeData.content === "string"
      ? Buffer.from(readmeData.content, "base64")
          .toString("utf-8")
          .slice(0, 4000)
      : "";

  // Grounding enrichment, after the public-only gate: the file tree, recent
  // commits and the contents of a few key files, so the model describes
  // what is actually in the repo instead of inventing architecture from a
  // README excerpt. Every call is fail-soft (see fetchJsonSafely) and the
  // values are sanitised in buildRepoContext before they reach the model.
  const defaultBranch =
    typeof repoData.default_branch === "string" &&
    repoData.default_branch.length > 0
      ? repoData.default_branch
      : "main";
  const [treeData, commitsData] = await Promise.all([
    fetchJsonSafely(
      `${base}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
      headers
    ),
    fetchJsonSafely(`${base}/commits?per_page=5`, headers),
  ]);

  const treeEntries =
    treeData && typeof treeData === "object"
      ? (((treeData as { tree?: unknown }).tree as
          | { path?: unknown; type?: unknown; size?: unknown }[]
          | undefined) ?? [])
      : [];
  const blobs = treeEntries.filter(
    (e): e is { path: string; type?: unknown; size?: number } =>
      typeof e.path === "string" && e.type === "blob"
  );
  const fileTree = treeEntries
    .filter(
      (e): e is { path: string; type?: unknown; size?: number } =>
        typeof e.path === "string" && e.type !== "tree"
    )
    .map((e) => e.path)
    .slice(0, 80);
  const keyFilePaths = selectKeyFiles(
    blobs.map((e) => ({ path: e.path, size: e.size }))
  );

  const recentCommits: GroundedCommit[] = Array.isArray(commitsData)
    ? commitsData
        .map((c) => {
          const commit = (c as { commit?: { message?: unknown } }).commit;
          const sha = (c as { sha?: unknown }).sha;
          const message =
            typeof commit?.message === "string"
              ? commit.message.split("\n")[0].trim()
              : "";
          return {
            message,
            sha: typeof sha === "string" ? sha.slice(0, 7) : undefined,
          };
        })
        .filter((c) => c.message.length > 0)
        .slice(0, 5)
    : [];

  const keyFiles: GroundedKeyFile[] = [];
  if (keyFilePaths.length > 0) {
    const fileDataList = await Promise.all(
      keyFilePaths.map((path) =>
        fetchJsonSafely(
          `${base}/contents/${path
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`,
          headers
        )
      )
    );
    fileDataList.forEach((data, index) => {
      const excerpt = decodeBase64Content(data, 1500);
      if (excerpt) keyFiles.push({ path: keyFilePaths[index], excerpt });
    });
  }

  return {
    name: typeof repoData.name === "string" ? repoData.name : repo,
    description:
      typeof repoData.description === "string" ? repoData.description : null,
    topics: Array.isArray(repoData.topics)
      ? repoData.topics.filter((t): t is string => typeof t === "string")
      : [],
    languages: Object.keys(languages),
    stars:
      typeof repoData.stargazers_count === "number"
        ? repoData.stargazers_count
        : 0,
    readme,
    fileTree,
    keyFiles,
    recentCommits,
  };
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Validate the request before spending any rate-limit or AI quota on it.
  let body: unknown;
  try {
    body = JSON.parse(await readBoundedText(req, MAX_BODY_BYTES));
  } catch (error) {
    return error instanceof RequestBodyTooLargeError
      ? NextResponse.json({ error: "Request too large" }, { status: 413 })
      : NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const { repoUrl, action, question } = body as Record<string, unknown>;

  if (typeof repoUrl !== "string" || !repoUrl.trim())
    return NextResponse.json({ error: "repo URL required" }, { status: 400 });

  const target = parseGitHubRepoUrl(repoUrl);
  if (!target)
    return NextResponse.json({ error: "Invalid GitHub URL" }, { status: 400 });

  if (!isTutorAction(action))
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  let chatQuestion = "";
  if (action === "chat") {
    chatQuestion = typeof question === "string" ? question.trim() : "";
    if (!chatQuestion)
      return NextResponse.json({ error: "Question required" }, { status: 400 });
    if (chatQuestion.length > MAX_QUESTION_CHARS)
      return NextResponse.json(
        { error: `Question must be at most ${MAX_QUESTION_CHARS} characters` },
        { status: 400 }
      );
  }

  if (!process.env.GROQ_API_KEY)
    return NextResponse.json({ error: TUTOR_UNAVAILABLE }, { status: 503 });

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
    const repo = await fetchRepoData(
      target.owner,
      target.repo,
      session.accessToken
    );
    if (!repo)
      return NextResponse.json({ error: REPO_NOT_PUBLIC }, { status: 404 });
    const techStack = repo.languages.join(", ") || "Unknown";
    const context = buildRepoContext(repo);

    // Every action below is a paid model call: share the durable per-user and
    // global AI budget used by the other AI routes (fails closed in
    // production without Redis). Checked after the repository is found, so
    // a mistyped or private repo does not use up the budget.
    const quota = await checkAiQuota(
      session.githubId ??
        session.githubLogin ??
        session.user?.email ??
        "unknown"
    );
    if (quota) return quota;

    if (action === "analyze") {
      const analysis = await callGroq(
        buildTutorMessages("analyze", context),
        1024
      );
      return NextResponse.json({
        analysis: analysis ?? "No response generated.",
        techStack,
        description: repo.description,
      });
    }

    if (action === "questions") {
      const raw = await callGroq(buildTutorMessages("questions", context), 700);
      let questions = parseInterviewQuestionsStrict(raw ?? "");
      if (!questions) {
        // One repair attempt: ask for the same questions as strict JSON.
        // The previous reply is not echoed back — it is model output and
        // could contain text copied from the repository.
        const repair = await callGroq(
          [
            ...buildTutorMessages("questions", context),
            {
              role: "user",
              content:
                'Your previous reply was not valid JSON in the exact shape { "easy": string[3], "medium": string[3], "advanced": string[3] }. Return ONLY that JSON, no other text.',
            },
          ],
          700
        );
        questions = parseInterviewQuestionsStrict(repair ?? "");
      }
      // Never fall back to generic questions unrelated to this repo:
      // derive them from the repo's real name, tech stack and top file.
      return NextResponse.json({
        questions:
          questions ??
          buildRepoSpecificFallbackQuestions(
            repo.name,
            repo.languages,
            repo.keyFiles?.[0]?.path
          ),
      });
    }

    const answer = await callGroq(
      buildTutorMessages("chat", context, chatQuestion),
      400
    );
    return NextResponse.json({ answer: answer ?? "No response generated." });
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
