import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextRequest, NextResponse } from "next/server";
import { groqChatCompletion } from "@/lib/groq";
import {
  isTemporaryFallback,
  keepCompleteSentences,
  readGroqReply,
} from "@/lib/groq-response";
import {
  aiCacheKey,
  getOrGenerate,
  keepBriefly,
  showOnce,
} from "@/lib/ai-cache";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { checkAiQuota, refundAiQuota } from "@/lib/ai-quota";
import { aiMaxTokensFor, getAiLocaleFromRequest } from "@/lib/ai-language";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import { cacheGet, cacheSet } from "@/lib/metrics-cache";
import { README_SOURCE_CHARS } from "@/lib/readme-retrieval";
import {
  buildPracticeRepoContext,
  buildRepoContext,
  buildRepoSpecificFallbackQuestions,
  buildTutorMessages,
  isTutorAction,
  MAX_ANSWER_CHARS,
  MAX_QUESTION_CHARS,
  parseGitHubRepoUrl,
  parseInterviewQuestionsStrict,
  parsePracticeFeedback,
  selectKeyFiles,
  type ChatMessage,
  type GroundedCommit,
  type GroundedKeyFile,
  type GroundedSnapshot,
} from "@/lib/project-tutor";
import {
  normalizeChatHistory,
  type ChatHistoryMessage,
} from "@/lib/project-tutor-history";

const TUTOR_LIMIT = 20;
const TUTOR_WINDOW_SECONDS = 60 * 60; // 1 hour
// Fits a 1,000-character question plus bounded chat history (at most 4,000
// characters, up to 3 UTF-8 bytes each) with room for JSON overhead.
const MAX_BODY_BYTES = 24 * 1024;
const PROVIDER_TIMEOUT_MS = 25_000;
/** Grounded snapshots are cached per public repo for an hour. */
const GROUNDED_CACHE_TTL_SECONDS = 60 * 60;
/**
 * A top-level tree larger than this is treated like a truncated one: the
 * tutor does not need (or want) to page through thousands of entries to
 * find five key files.
 */
const MAX_ROOT_TREE_ENTRIES = 1000;

const TUTOR_UNAVAILABLE = "The tutor is unavailable right now.";
const REPO_NOT_PUBLIC = "Repository not found or not public";

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: TUTOR_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

const TUTOR_TEMPERATURE = 0.7;

type GroqReplyResult = {
  text: string | null;
  truncated: boolean;
  /**
   * Groq sent back some content, even if it was too cut off to show. False
   * for an error, a timeout or an empty reply, which shouldn't cost AI quota.
   */
  answered: boolean;
  retryAfter?: string;
  /** A stand-in model wrote it while the preferred one was briefly unavailable. */
  temporaryFallback?: boolean;
};

function tutorUnavailableResponse(retryAfter?: string) {
  return NextResponse.json(
    { error: TUTOR_UNAVAILABLE },
    {
      status: 503,
      ...(retryAfter ? { headers: { "Retry-After": retryAfter } } : {}),
    }
  );
}

/**
 * Calls Groq for Project Tutor and degrades provider errors (non-OK HTTP,
 * timeouts, transport failures, malformed JSON, empty output) to `{ text: null }`
 * so `questions` reaches repo-specific fallbacks and `analyze`/`chat` return a
 * localized 503 instead of crashing 500 or returning HTTP 200 empty-reply text.
 */
async function callGroqReply(
  messages: ChatMessage[],
  maxTokens: number
): Promise<GroqReplyResult> {
  let res: Response;
  try {
    res = await groqChatCompletion(
      { messages, max_tokens: maxTokens, temperature: TUTOR_TEMPERATURE },
      { signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) }
    );
  } catch (err) {
    console.error("[project-tutor] Groq request failed:", err);
    return { text: null, truncated: false, answered: false };
  }

  if (!res) {
    console.error("[project-tutor] Groq request returned no response");
    return { text: null, truncated: false, answered: false };
  }

  if (!res.ok) {
    const rawRetryAfter = res.headers?.get?.("retry-after")?.trim();
    const retryAfter =
      res.status === 429 && rawRetryAfter ? rawRetryAfter : undefined;
    const errorBody = await res.text?.().catch(() => "");
    console.error("[project-tutor] Groq API error", res.status, errorBody);
    return { text: null, truncated: false, answered: false, retryAfter };
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch (err) {
    console.error("[project-tutor] Invalid Groq JSON response:", err);
    return { text: null, truncated: false, answered: false };
  }

  // A reply cut off at max_tokens keeps only its complete sentences; a
  // cut-off questions reply stays invalid JSON, so that action still falls
  // back to its default questions.
  const { content, truncated } = readGroqReply(data, "project-tutor");
  const text = truncated ? keepCompleteSentences(content) : content.trim();
  return {
    text: text || null,
    truncated,
    answered: content.trim() !== "",
    temporaryFallback: isTemporaryFallback(res),
  };
}

/**
 * Analysis and interview questions depend only on the repository, so every
 * player shares one stored answer: opening a repo again, or one someone else
 * already opened, costs no Groq call and no AI quota. The key is the exact
 * model request, so a changed README, file tree or commit gets a fresh
 * answer. Safe to share because fetchRepoData only lets public repos through.
 *
 * `parse` returns null for output that must not be reused. That, a failed
 * call, and a reply cut off at max_tokens are never stored (a cut-off reply
 * is still returned once, as before).
 *
 * The AI quota unit is given back when Groq never answered.
 */
async function sharedRepoAnswer<T>(
  feature: string,
  messages: ChatMessage[],
  maxTokens: number,
  quotaUser: string,
  parse: (text: string) => T | null
): Promise<{ value: T | null; retryAfter?: string } | { quota: Response }> {
  let refusal: Response | null = null;
  let retryAfter: string | undefined;
  let charged = false;
  let answered = false;
  const answer = await getOrGenerate<T>({
    key: aiCacheKey(feature, {
      messages,
      max_tokens: maxTokens,
      temperature: TUTOR_TEMPERATURE,
    }),
    allowCall: async () => {
      refusal = await checkAiQuota(quotaUser);
      charged = !refusal;
      return !refusal;
    },
    generate: async () => {
      const reply = await callGroqReply(messages, maxTokens);
      retryAfter = reply.retryAfter;
      answered = reply.answered;
      const parsed = reply.text ? parse(reply.text) : null;
      // Every caller sharing this request gets the cut-off reply; none
      // stores it.
      if (reply.truncated) return showOnce(parsed);
      // One a stand-in model wrote while the preferred one was rate limited
      // is shared for 10 minutes only: players opening the repo meanwhile
      // don't each pay for another call, and the preferred model is asked
      // again soon after.
      return reply.temporaryFallback ? keepBriefly(parsed) : parsed;
    },
  });
  if (answer.refused && refusal) return { quota: refusal };
  if (charged && !answered) await refundAiQuota(quotaUser);
  return { value: answer.value, retryAfter };
}

/**
 * Two significant figures (230,051 → 230,000). The star count is part of the
 * prompt, so an exact count would miss the cache on every new star.
 */
function roughStars(stars: number): number {
  if (stars < 100) return stars;
  const step = 10 ** (Math.floor(Math.log10(stars)) - 1);
  return Math.round(stars / step) * step;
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

/**
 * A primary GitHub read other than the repository itself (README,
 * languages). A repository without a README answers 404, and one with no
 * detected languages answers 200 with `{}`: both are normal and stay empty.
 * A rejected token or a GitHub outage is not, and has to fail the same way
 * the repository read does — before any AI quota is spent analysing data
 * GitHub never actually returned. (Rate limits never reach here: those
 * throw out of githubRequest and keep surfacing as 429s.)
 */
function assertPrimaryReadUsable(res: Response, what: string): void {
  if (res.status === 401) throw new GitHubSessionExpiredError();
  if (res.status >= 500)
    throw new Error(`GitHub ${what} fetch failed: ${res.status}`);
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
 * Cache key for a grounded snapshot. The snapshot is public-repo data,
 * identical for every user, so it is keyed by owner/repo and default branch —
 * never by user (metricsCacheKey is per-user and does not apply here).
 */
function groundedCacheKey(
  owner: string,
  repo: string,
  defaultBranch: string
): string {
  return `project-tutor:grounded:${owner.toLowerCase()}/${repo.toLowerCase()}:${encodeURIComponent(defaultBranch)}`;
}

type GitHubTreeEntry = {
  path?: unknown;
  type?: unknown;
  sha?: unknown;
  size?: unknown;
};

/** The `tree` array of a git-trees response, or null when unusable. */
function treeEntriesOf(data: unknown): GitHubTreeEntry[] | null {
  if (!data || typeof data !== "object") return null;
  const tree = (data as { tree?: unknown }).tree;
  return Array.isArray(tree) ? (tree as GitHubTreeEntry[]) : null;
}

/**
 * A top-level tree is usable for grounding only when GitHub returned it
 * whole: not flagged `truncated`, and not implausibly large. Anything else
 * skips tree-derived grounding (the commits section may still be used).
 */
function isUsableTree(
  data: unknown,
  entries: GitHubTreeEntry[] | null
): boolean {
  if (entries === null) return false;
  if (entries.length > MAX_ROOT_TREE_ENTRIES) return false;
  return (data as { truncated?: unknown }).truncated !== true;
}

/** Defensive shape check: a cached value is only trusted if it looks like a snapshot. */
function isGroundedSnapshot(value: unknown): value is GroundedSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.fileTree) &&
    Array.isArray(v.keyFiles) &&
    Array.isArray(v.recentCommits)
  );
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

  assertPrimaryReadUsable(readmeRes, "README");
  assertPrimaryReadUsable(languagesRes, "languages");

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
          .slice(0, README_SOURCE_CHARS)
      : "";

  // Grounding enrichment, after the public-only gate: the file tree, recent
  // commits and the contents of a few key files, so the model describes
  // what is actually in the repo instead of inventing architecture from a
  // README excerpt.
  //
  // Cost, since this runs on every tutor request: the grounded snapshot is
  // cached per owner/repo for an hour (public-repo data, identical for
  // every user), so follow-up chat messages and the questions call reuse
  // it. On a cache hit there are 0 extra GitHub calls; on a cold miss at
  // most 8 (root tree, src tree, commits, up to 5 file contents). The tree
  // is fetched top-level only, never recursively, and a truncated or
  // implausibly large tree skips tree-derived grounding — no multi-MB JSON
  // is ever parsed. Every call is fail-soft (see fetchJsonSafely) and the
  // values are sanitised in buildRepoContext before they reach the model.
  const defaultBranch =
    typeof repoData.default_branch === "string" &&
    repoData.default_branch.length > 0
      ? repoData.default_branch
      : "main";

  const cacheKey = groundedCacheKey(owner, repo, defaultBranch);
  const cachedSnapshot = await cacheGet<GroundedSnapshot>(
    cacheKey,
    GROUNDED_CACHE_TTL_SECONDS
  );

  let fileTree: string[] = [];
  let keyFiles: GroundedKeyFile[] = [];
  let recentCommits: GroundedCommit[] = [];

  if (isGroundedSnapshot(cachedSnapshot)) {
    ({ fileTree, keyFiles, recentCommits } = cachedSnapshot);
  } else {
    // A section whose read failed is left out of this answer, and the
    // snapshot is then not cached, so the next request reads it again.
    let complete = true;
    const readSection = async (url: string) => {
      const data = await fetchJsonSafely(url, headers);
      if (data === null) complete = false;
      return data;
    };
    const [rootTreeData, commitsData] = await Promise.all([
      readSection(`${base}/git/trees/${encodeURIComponent(defaultBranch)}`),
      readSection(`${base}/commits?per_page=5`),
    ]);

    const rootEntries = treeEntriesOf(rootTreeData);
    const rootUsable = isUsableTree(rootTreeData, rootEntries);

    // The repo root, plus what is directly inside src/ (one small, separate
    // tree fetch by sha — never a recursive listing). If the src-tree
    // fetch fails, the root alone is used. Key files are picked from the
    // files only, but the structure shown to the model names the folders
    // too, with a trailing "/": without them, a repo whose code lives in
    // app/, src/main/ or a package folder looks like a few config files.
    const listedFiles: { path: string; size?: number }[] = [];
    const structure: string[] = [];
    const addEntries = (entries: GitHubTreeEntry[], prefix: string) => {
      for (const entry of entries) {
        if (typeof entry.path !== "string") continue;
        const path = `${prefix}${entry.path}`;
        if (entry.type === "tree") {
          structure.push(`${path}/`);
        } else if (entry.type === "blob") {
          structure.push(path);
          listedFiles.push({
            path,
            size: typeof entry.size === "number" ? entry.size : undefined,
          });
        }
      }
    };
    if (rootUsable && rootEntries) {
      addEntries(rootEntries, "");
      const srcEntry = rootEntries.find(
        (e) =>
          e.type === "tree" && e.path === "src" && typeof e.sha === "string"
      );
      if (srcEntry) {
        const srcTreeData = await readSection(
          `${base}/git/trees/${encodeURIComponent(srcEntry.sha as string)}`
        );
        const srcEntries = treeEntriesOf(srcTreeData);
        if (srcEntries !== null) addEntries(srcEntries, "src/");
      }
    }
    fileTree = structure.slice(0, 80);
    const keyFilePaths = selectKeyFiles(listedFiles);

    recentCommits = Array.isArray(commitsData)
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

    if (keyFilePaths.length > 0) {
      const fileDataList = await Promise.all(
        keyFilePaths.map((path) =>
          readSection(
            `${base}/contents/${path
              .split("/")
              .map(encodeURIComponent)
              .join("/")}`
          )
        )
      );
      fileDataList.forEach((data, index) => {
        const excerpt = decodeBase64Content(data, 1500);
        if (excerpt) keyFiles.push({ path: keyFilePaths[index], excerpt });
      });
    }

    // Never cache an empty, tree-less or partial snapshot: a transient
    // GitHub failure must not poison the cache for an hour.
    const hasGrounding =
      fileTree.length > 0 || keyFiles.length > 0 || recentCommits.length > 0;
    if (rootUsable && complete && hasGrounding) {
      await cacheSet(
        cacheKey,
        { fileTree, keyFiles, recentCommits },
        GROUNDED_CACHE_TTL_SECONDS
      );
    }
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
        ? roughStars(repoData.stargazers_count)
        : 0,
    defaultBranch,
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

  const { repoUrl, action, question, history, interviewQuestion, answer } =
    body as Record<string, unknown>;

  if (typeof repoUrl !== "string" || !repoUrl.trim())
    return NextResponse.json({ error: "repo URL required" }, { status: 400 });

  const target = parseGitHubRepoUrl(repoUrl);
  if (!target)
    return NextResponse.json({ error: "Invalid GitHub URL" }, { status: 400 });

  if (!isTutorAction(action))
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  let chatQuestion = "";
  let chatHistory: ChatHistoryMessage[] = [];
  if (action === "chat") {
    chatQuestion = typeof question === "string" ? question.trim() : "";
    if (!chatQuestion)
      return NextResponse.json({ error: "Question required" }, { status: 400 });
    if (chatQuestion.length > MAX_QUESTION_CHARS)
      return NextResponse.json(
        { error: `Question must be at most ${MAX_QUESTION_CHARS} characters` },
        { status: 400 }
      );
    const parsedHistory = normalizeChatHistory(history);
    if (!parsedHistory.ok)
      return NextResponse.json({ error: parsedHistory.error }, { status: 400 });
    chatHistory = parsedHistory.history;
  }

  let practiceQuestion = "";
  let practiceAnswer = "";
  if (action === "practice") {
    practiceQuestion =
      typeof interviewQuestion === "string" ? interviewQuestion.trim() : "";
    if (!practiceQuestion)
      return NextResponse.json(
        { error: "Interview question required" },
        { status: 400 }
      );
    if (practiceQuestion.length > MAX_QUESTION_CHARS)
      return NextResponse.json(
        {
          error: `Interview question must be at most ${MAX_QUESTION_CHARS} characters`,
        },
        { status: 400 }
      );
    practiceAnswer = typeof answer === "string" ? answer.trim() : "";
    if (!practiceAnswer)
      return NextResponse.json({ error: "Answer required" }, { status: 400 });
    if (practiceAnswer.length > MAX_ANSWER_CHARS)
      return NextResponse.json(
        { error: `Answer must be at most ${MAX_ANSWER_CHARS} characters` },
        { status: 400 }
      );
  }

  if (!process.env.GROQ_API_KEY) return tutorUnavailableResponse();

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
    // Every model call below shares the durable per-user and global AI
    // budget used by the other AI routes (fails closed in production without
    // Redis). Checked after the repository is found, so a mistyped or private
    // repo does not use up the budget, and skipped when a stored answer is
    // reused, since that costs no model call.
    const quotaUser =
      session.githubId ??
      session.githubLogin ??
      session.user?.email ??
      "unknown";

    const locale = getAiLocaleFromRequest(req);

    if (action === "practice") {
      // Practice answers are user-specific, so they bypass sharedRepoAnswer
      // and make at most one Groq call with no repair retry.
      const built = buildPracticeRepoContext(
        repo,
        practiceQuestion,
        practiceAnswer,
        {
          owner: target.owner,
          repo: target.repo,
          defaultBranch: repo.defaultBranch,
        }
      );
      const quota = await checkAiQuota(quotaUser);
      if (quota) return quota;
      const reply = await callGroqReply(
        buildTutorMessages(
          "practice",
          built.context,
          practiceQuestion,
          locale,
          [],
          practiceAnswer
        ),
        aiMaxTokensFor(locale, 800)
      );
      if (!reply.text) return tutorUnavailableResponse(reply.retryAfter);
      const feedback = parsePracticeFeedback(reply.text, built.grounding);
      if (!feedback) return tutorUnavailableResponse();
      return NextResponse.json({ feedback });
    }

    const techStack = repo.languages.join(", ") || "Unknown";
    // Chat picks the README sections that match the question, and the
    // student's earlier questions so follow-ups keep their topic; analysis
    // and interview questions keep the README's opening (and their stored
    // answers). Only the student's turns count, never the tutor's replies.
    const context =
      action === "chat"
        ? buildRepoContext(
            repo,
            chatQuestion,
            chatHistory.filter((m) => m.role === "user").map((m) => m.content)
          )
        : buildRepoContext(repo);

    if (action === "analyze") {
      const result = await sharedRepoAnswer(
        "tutor-analyze",
        buildTutorMessages("analyze", context, undefined, locale),
        aiMaxTokensFor(locale, 1024),
        quotaUser,
        (text) => text
      );
      if ("quota" in result) return result.quota;
      if (!result.value) return tutorUnavailableResponse(result.retryAfter);
      return NextResponse.json({
        analysis: result.value,
        techStack,
        description: repo.description,
      });
    }

    if (action === "questions") {
      // One strict parse; a bad reply goes straight to repo-specific
      // fallback questions — no second (repair) model call — and is not
      // stored, so the next open asks again.
      const result = await sharedRepoAnswer(
        "tutor-questions",
        buildTutorMessages("questions", context, undefined, locale),
        aiMaxTokensFor(locale, 700),
        quotaUser,
        parseInterviewQuestionsStrict
      );
      if ("quota" in result) return result.quota;
      const questions = result.value;
      // Never fall back to generic questions unrelated to this repo:
      // derive them from the repo's real name, tech stack and top file.
      return NextResponse.json({
        questions:
          questions ??
          buildRepoSpecificFallbackQuestions(
            repo.name,
            repo.languages,
            // selectKeyFiles lists package.json first; name a source file.
            repo.keyFiles?.find((file) => file.path !== "package.json")?.path
          ),
      });
    }

    // Chat isn't stored: free-typed questions almost never repeat.
    const quota = await checkAiQuota(quotaUser);
    if (quota) return quota;
    const reply = await callGroqReply(
      buildTutorMessages("chat", context, chatQuestion, locale, chatHistory),
      aiMaxTokensFor(locale, 400)
    );
    if (!reply.answered) await refundAiQuota(quotaUser);
    if (!reply.text) return tutorUnavailableResponse(reply.retryAfter);
    return NextResponse.json({ answer: reply.text });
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
