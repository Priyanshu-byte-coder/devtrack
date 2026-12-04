import "server-only";
import { githubRequest } from "@/lib/github-request";

/**
 * Grounded context for the Project Tutor.
 *
 * The tutor used to receive only a repo description, the language list and
 * the first 2,000 characters of the README, then was asked to explain the
 * architecture, tradeoffs and challenges of the project. With so little to
 * work from, the model had to invent most of its answer.
 *
 * This module fetches what the model actually needs — the file tree, a few
 * key source files and recent commit messages — and formats it into one
 * capped context string. It also strictly validates the interview
 * questions the model returns (same discipline as `safeParseJSON` plus the
 * hallucination validators in `src/lib/cv/cv-ai-generator.ts`), and builds
 * a repo-specific fallback when the model output is unusable. Nothing here
 * invents file names, technologies or commit messages: a failed fetch
 * omits that section instead of fabricating it.
 */

// ── Constants ────────────────────────────────────────────────────────────────

const README_EXCERPT_CHARS = 2000;
const KEY_FILE_EXCERPT_CHARS = 1500;
const MAX_KEY_FILES = 5;
const MAX_TREE_ENTRIES = 80;
const MAX_COMMITS = 5;
/** Total budget for the formatted context string sent to the model. */
const MAX_CONTEXT_CHARS = 8000;

// ── Types ────────────────────────────────────────────────────────────────────

export interface TutorRepoData {
  name?: string;
  description?: string | null;
  topics?: string[];
  stargazers_count?: number;
  default_branch?: string;
  [key: string]: unknown;
}

export interface TutorKeyFile {
  path: string;
  excerpt: string;
}

export interface TutorCommit {
  message: string;
  sha?: string;
}

export interface TutorRepoContext {
  repoData: TutorRepoData;
  readmeContent: string;
  languages: Record<string, number>;
  fileTree: string[];
  keyFiles: TutorKeyFile[];
  recentCommits: TutorCommit[];
}

export interface TutorQuestions {
  easy: string[];
  medium: string[];
  advanced: string[];
}

export interface TutorContextExtra {
  fileTree?: string[];
  keyFiles?: TutorKeyFile[];
  recentCommits?: TutorCommit[];
}

// ── Context builder ──────────────────────────────────────────────────────────

/**
 * Formats the grounded context string for the tutor prompts.
 *
 * Only facts passed in are rendered — the repo name/description, the
 * languages the GitHub API reported, topics, stars, the README excerpt,
 * the file tree, key-file excerpts and recent commit messages. Sections
 * with no data are omitted, never filled in with guesses.
 */
export function buildTutorContext(
  repoData: TutorRepoData,
  readmeContent: string,
  languages: Record<string, number>,
  extra: TutorContextExtra = {}
): string {
  const repoName = repoData.name ?? "unknown";
  const description = repoData.description ?? "No description";
  const techStack = Object.keys(languages).join(", ") || "Unknown";
  const topics = (repoData.topics ?? []).join(", ");
  const stars = repoData.stargazers_count ?? 0;

  const sections: string[] = [
    `Project: ${repoName}`,
    `Description: ${description}`,
    `Tech Stack: ${techStack}`,
    `Topics: ${topics}`,
    `Stars: ${stars}`,
    `README (excerpt): ${readmeContent || "(none)"}`,
  ];

  const fileTree = extra.fileTree ?? [];
  if (fileTree.length > 0) {
    sections.push(`File tree:\n${fileTree.map((p) => `- ${p}`).join("\n")}`);
  }

  const keyFiles = extra.keyFiles ?? [];
  if (keyFiles.length > 0) {
    sections.push(
      keyFiles.map((f) => `--- ${f.path} ---\n${f.excerpt}`).join("\n\n")
    );
  }

  const recentCommits = extra.recentCommits ?? [];
  if (recentCommits.length > 0) {
    sections.push(
      `Recent commits:\n${recentCommits.map((c) => `- ${c.message}`).join("\n")}`
    );
  }

  return sections.join("\n\n").slice(0, MAX_CONTEXT_CHARS);
}

// ── Strict question validation ───────────────────────────────────────────────

/**
 * Parses and strictly validates the model's interview-questions reply.
 *
 * Accepts only the exact shape `{ easy: string[3], medium: string[3],
 * advanced: string[3] }`, with every entry a non-empty string and no
 * duplicated question across the whole set. Markdown fences and a short
 * prose wrapper are tolerated, as in `safeParseJSON` — anything else
 * returns `null` so the caller can retry or fall back. No generic
 * fallback questions live in this function.
 */
export function parseTutorQuestions(raw: string): TutorQuestions | null {
  if (typeof raw !== "string" || !raw.trim()) return null;

  const cleaned = raw
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Models often wrap the JSON in a sentence ("Here are the questions: ...").
    // Retry on the outermost object in the reply.
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 3 ||
    !keys.includes("easy") ||
    !keys.includes("medium") ||
    !keys.includes("advanced")
  ) {
    return null;
  }

  const questions: TutorQuestions = { easy: [], medium: [], advanced: [] };
  const seen = new Set<string>();

  for (const level of ["easy", "medium", "advanced"] as const) {
    const list = record[level];
    if (!Array.isArray(list) || list.length !== 3) return null;
    for (const entry of list) {
      if (typeof entry !== "string" || !entry.trim()) return null;
      const question = entry.trim();
      if (seen.has(question.toLowerCase())) return null;
      seen.add(question.toLowerCase());
      questions[level].push(question);
    }
  }

  return questions;
}

// ── Repo-specific fallback questions ─────────────────────────────────────────

/**
 * Builds interview questions derived ONLY from real context: the repo
 * name, its reported tech stack and the top key file, if any. Every
 * question names the repo or one of its real technologies, so a broken
 * model reply degrades to something still about this project — never to
 * the old generic list ("What technologies did you use?",
 * "How would you scale this?"). When even the tech stack is unknown,
 * the questions still name the repo and stay honest about that.
 */
export function buildFallbackTutorQuestions(input: {
  repoName: string;
  techStack: string[];
  topFile?: string;
}): TutorQuestions {
  const repoName = input.repoName || "this project";
  const tech = input.techStack.filter(Boolean);
  const primaryTech = tech[0] ?? null;
  const secondaryTech = tech[1] ?? null;
  const topFile = input.topFile ?? null;

  const techPhrase = primaryTech
    ? `${primaryTech}${secondaryTech ? ` and ${secondaryTech}` : ""}`
    : null;

  return {
    easy: [
      `What does ${repoName} do, and what problem does it solve?`,
      primaryTech
        ? `What is ${primaryTech} used for in ${repoName}?`
        : `What is the main entry point of ${repoName}, based on its file tree?`,
      `How would you get ${repoName} running on a new machine, based on its README?`,
    ],
    medium: [
      topFile
        ? `How is ${topFile} structured in ${repoName}, and what does it own?`
        : `How is the codebase of ${repoName} organised, based on its file tree?`,
      techPhrase
        ? `How do ${techPhrase} fit together in ${repoName}?`
        : `Which parts of ${repoName} depend on each other, and why?`,
      `What is the most important design decision in ${repoName}, and what tradeoff did it involve?`,
    ],
    advanced: [
      primaryTech
        ? `How would you scale ${repoName}'s use of ${primaryTech} if its usage grew 10x?`
        : `How would you scale ${repoName} if its usage grew 10x?`,
      primaryTech
        ? `How would you secure ${repoName}'s use of ${primaryTech}?`
        : `What are the main failure modes in ${repoName}, and how would you handle them?`,
      `What would you change in ${repoName} to make it easier to maintain?`,
    ],
  };
}

// ── Repo fetching ────────────────────────────────────────────────────────────

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".rb",
  ".php",
]);

function isCodeFile(path: string): boolean {
  return [...CODE_EXTENSIONS].some((ext) => path.endsWith(ext));
}

function isSkippablePath(path: string): boolean {
  return (
    path.startsWith("node_modules/") ||
    path.startsWith("dist/") ||
    path.startsWith(".next/") ||
    path.endsWith(".lock") ||
    path.endsWith(".min.js") ||
    path.endsWith(".map")
  );
}

/**
 * Picks the key files to ground the tutor in, from a git-tree listing.
 * `package.json` first (it names the real stack and scripts), then the
 * largest source files under `src/`, then other code files — never
 * generated, vendored or lock files. Returns at most MAX_KEY_FILES paths.
 */
export function selectKeyFiles(
  treePaths: { path: string; size?: number }[]
): string[] {
  const blobs = treePaths.filter((e) => !isSkippablePath(e.path));
  const picked: string[] = [];

  const packageJson = blobs.find((e) => e.path === "package.json");
  if (packageJson) picked.push(packageJson.path);

  const srcFiles = blobs
    .filter((e) => e.path.startsWith("src/") && isCodeFile(e.path))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  for (const file of srcFiles) {
    if (picked.length >= MAX_KEY_FILES) break;
    if (!picked.includes(file.path)) picked.push(file.path);
  }

  const otherCode = blobs
    .filter((e) => isCodeFile(e.path) && !e.path.startsWith("src/"))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  for (const file of otherCode) {
    if (picked.length >= MAX_KEY_FILES) break;
    if (!picked.includes(file.path)) picked.push(file.path);
  }

  return picked.slice(0, MAX_KEY_FILES);
}

function decodeBase64Content(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const content = (data as { content?: unknown }).content;
  if (typeof content !== "string" || !content) return "";
  try {
    return Buffer.from(content.replace(/\s/g, ""), "base64")
      .toString("utf-8")
      .slice(0, README_EXCERPT_CHARS);
  } catch {
    return "";
  }
}

async function fetchJsonSafely(
  url: string,
  headers: Record<string, string>
): Promise<unknown | null> {
  try {
    const res = await githubRequest(url, { headers });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    // Secondary enrichment (tree / commits / file contents) must never
    // break the tutor: a failed fetch omits that section.
    return null;
  }
}

/**
 * Fetches everything the tutor needs about a repo, in a fixed order:
 * repo metadata, README and languages in parallel, then the git tree,
 * then recent commits, then the contents of up to 5 key files.
 *
 * The first three calls are the ones the old `fetchRepoData` made and
 * still fail loudly (so GitHub rate limits keep surfacing as 429s); the
 * tree, commits and file contents are enrichment and fail gracefully to
 * an empty section. No file name, technology or commit message is ever
 * invented — everything returned came from the GitHub API.
 */
export async function fetchTutorRepoContext(
  owner: string,
  repo: string
): Promise<TutorRepoContext> {
  const token = process.env.GITHUB_TOKEN;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);
  const [repoRes, readmeRes, languagesRes] = await Promise.all([
    githubRequest(`https://api.github.com/repos/${safeOwner}/${safeRepo}`, {
      headers,
    }),
    githubRequest(
      `https://api.github.com/repos/${safeOwner}/${safeRepo}/readme`,
      { headers }
    ),
    githubRequest(
      `https://api.github.com/repos/${safeOwner}/${safeRepo}/languages`,
      { headers }
    ),
  ]);

  const repoData = (repoRes.ok ? await repoRes.json() : {}) as TutorRepoData;
  const readmeData = readmeRes.ok ? await readmeRes.json() : {};
  const languages = (
    languagesRes.ok ? await languagesRes.json() : {}
  ) as Record<string, number>;

  const readmeContent = decodeBase64Content(readmeData);

  const defaultBranch =
    typeof repoData.default_branch === "string" &&
    repoData.default_branch.length > 0
      ? repoData.default_branch
      : "main";

  const treeData = await fetchJsonSafely(
    `https://api.github.com/repos/${safeOwner}/${safeRepo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
    headers
  );
  const treeEntries =
    treeData && typeof treeData === "object"
      ? (((treeData as { tree?: unknown }).tree as
          { path?: unknown; type?: unknown; size?: unknown }[] | undefined) ??
        [])
      : [];
  const fileTree = treeEntries
    .filter(
      (e): e is { path: string; type?: unknown; size?: number } =>
        typeof e.path === "string" && e.type !== "tree"
    )
    .map((e) => e.path)
    .slice(0, MAX_TREE_ENTRIES);
  const keyFilePaths = selectKeyFiles(
    treeEntries
      .filter(
        (e): e is { path: string; type?: unknown; size?: number } =>
          typeof e.path === "string" && e.type === "blob"
      )
      .map((e) => ({ path: e.path, size: e.size }))
  );

  const commitsData = await fetchJsonSafely(
    `https://api.github.com/repos/${safeOwner}/${safeRepo}/commits?per_page=${MAX_COMMITS}`,
    headers
  );
  const recentCommits: TutorCommit[] = Array.isArray(commitsData)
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
        .slice(0, MAX_COMMITS)
    : [];

  const keyFiles: TutorKeyFile[] = [];
  if (keyFilePaths.length > 0) {
    const fileDataList = await Promise.all(
      keyFilePaths.map((path) =>
        fetchJsonSafely(
          `https://api.github.com/repos/${safeOwner}/${safeRepo}/contents/${path
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`,
          headers
        )
      )
    );
    fileDataList.forEach((data, index) => {
      const excerpt = decodeBase64Content(data).slice(
        0,
        KEY_FILE_EXCERPT_CHARS
      );
      if (excerpt) keyFiles.push({ path: keyFilePaths[index], excerpt });
    });
  }

  return {
    repoData,
    readmeContent,
    languages,
    fileTree,
    keyFiles,
    recentCommits,
  };
}
