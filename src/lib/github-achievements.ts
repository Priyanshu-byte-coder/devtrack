import { toDatabaseJson } from "@/lib/database-json";
import { githubRequest } from "@/lib/github-request";
import { supabaseAdmin } from "@/lib/supabase";

const GITHUB_API = "https://api.github.com";
const GITHUB_WEB_URL = "https://github.com";
const ACHIEVEMENT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GITHUB_WEB_HEADERS = {
  Accept: "text/html,application/xhtml+xml",
  "User-Agent": "DevTrack achievement sync",
};

export interface GitHubAchievement {
  slug: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
}

export interface GitHubAchievementsCache {
  achievements: GitHubAchievement[];
  syncedAt: string | null;
  error?: string | null;
}

const ACHIEVEMENT_DESCRIPTIONS: Record<string, string> = {
  "arctic-code-vault-contributor":
    "Contributed code to repositories preserved in the 2020 GitHub Arctic Code Vault.",
  "galaxy-brain": "Answered discussions with replies marked as accepted.",
  "pair-extraordinaire":
    "Coauthored commits that were merged into a repository.",
  "pull-shark": "Opened pull requests that were merged.",
  quickdraw: "Closed an issue or pull request shortly after opening it.",
  starstruck: "Created a repository that earned stars.",
  yolo: "Merged a pull request without a review.",
};

function logGitHubAchievements(
  level: "error" | "info",
  payload: Record<string, unknown>
): void {
  const message = JSON.stringify({
    event: "github_achievements_sync",
    timestamp: new Date().toISOString(),
    ...payload,
  });

  if (level === "error") {
    console.error(message);
  } else {
    console.info(message);
  }
}

/**
 * Decodes common HTML entities in a given string.
 * @param value - The string containing HTML entities.
 * @returns The decoded string.
 */
export function decodeHtml(value: string): string {
  // Decode &amp; last to avoid double-decoding entity sequences like &amp;lt;
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * Removes all HTML tags from a string and normalizes whitespace.
 * @param value - The HTML string.
 * @returns The plain text string without tags.
 */
export function stripTags(value: string): string {
  return decodeHtml(
    value
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/**
 * Converts a hyphenated slug into a capitalized title.
 * @param slug - The achievement slug (e.g., "pull-shark").
 * @returns The formatted title (e.g., "Pull Shark").
 */
export function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Converts a title into a hyphenated slug suitable for URLs.
 * @param title - The achievement title.
 * @returns The generated slug.
 */
export function slugFromTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function achievementDescription(slug: string, title: string): string {
  return ACHIEVEMENT_DESCRIPTIONS[slug] ?? `${title} achievement on GitHub.`;
}

/**
 * Ensures a given GitHub URL is absolute, prefixing it with the base GitHub URL if necessary.
 * @param value - The URL to process.
 * @returns The absolute GitHub URL.
 */
export function absoluteGitHubUrl(value: string): string {
  const decoded = decodeHtml(value);
  if (decoded.startsWith("http://") || decoded.startsWith("https://")) {
    return decoded;
  }
  if (decoded.startsWith("//")) {
    return `https:${decoded}`;
  }
  if (decoded.startsWith("/")) {
    return `${GITHUB_WEB_URL}${decoded}`;
  }
  return decoded;
}

/**
 * Extracts the value of a specific HTML attribute from a given HTML tag string.
 * @param tag - The HTML tag string.
 * @param attribute - The name of the attribute to extract.
 * @returns The attribute value, or null if not found.
 */
export function getHtmlAttribute(
  tag: string,
  attribute: string
): string | null {
  const pattern = new RegExp(`${attribute}="([^"]*)"`, "i");
  const match = tag.match(pattern);
  return match?.[1] ? decodeHtml(match[1]) : null;
}

/**
 * Extracts the achievement slug from its image URL.
 * @param imageUrl - The URL of the achievement image.
 * @returns The extracted slug, or null if it cannot be determined.
 */
export function slugFromAchievementImage(imageUrl: string): string | null {
  const fileName = imageUrl.split("/").pop()?.split("?")[0] ?? "";
  const match = fileName.match(
    /^(.+?)(?:-(?:default|badge|dark|light))?-[a-f0-9]{6,}\.png$/i
  );
  return match?.[1]?.toLowerCase() ?? null;
}

/**
 * Sanitizes a GitHub username by removing leading '@' and whitespace.
 * @param username - The raw username.
 * @returns The sanitized username.
 */
export function sanitizeGitHubLogin(username: string): string {
  return username.trim().replace(/^@/, "");
}

export function parseAchievementsFromProfileHtml(
  html: string,
  githubProfileUrl: string
): GitHubAchievement[] {
  const achievements = new Map<string, GitHubAchievement>();
  const anchorPattern =
    /<a\b[^>]*href="([^"]*\/achievements\/([^"?/#]+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const href = match[1];
    const slug = decodeHtml(match[2]).toLowerCase();
    const anchorHtml = match[3];
    const imgMatch = anchorHtml.match(
      /<img alt="" aria-hidden="true"\b[^>]*src="([^"]+)"[^>]*>/i
    );

    if (!imgMatch) {
      continue;
    }

    const imageUrl = absoluteGitHubUrl(imgMatch[1]);
    const altMatch = anchorHtml.match(
      /<img alt="" aria-hidden="true"\b[^>]*alt="([^"]*)"[^>]*>/i
    );
    const ariaMatch = anchorHtml.match(/aria-label="([^"]+)"/i);
    const titleMatch = anchorHtml.match(/title="([^"]+)"/i);
    const rawTitle =
      altMatch?.[1] || ariaMatch?.[1] || titleMatch?.[1] || titleFromSlug(slug);
    const title =
      stripTags(rawTitle.replace(/^Achievement:\s*/i, "")) ||
      titleFromSlug(slug);

    achievements.set(slug, {
      slug,
      title,
      description: achievementDescription(slug, title),
      imageUrl,
      url: githubProfileUrl,
    });
  }

  // Match any <img> whose alt starts with "Achievement:", whatever order its
  // attributes come in. GitHub's sidebar markup used to open with
  // alt="" aria-hidden="true"; it now leads with src, and a pattern tied to
  // the old attribute order silently found nothing.
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const imageTag = match[0];
    // Older markup carried two alt attributes (an empty one, then the real
    // one), so check them all.
    const altTitle = [...imageTag.matchAll(/\balt="([^"]*)"/gi)]
      .map((m) => decodeHtml(m[1]).match(/^\s*Achievement:\s*(.+)$/i)?.[1])
      .find(Boolean);
    if (!altTitle) continue;
    const title = stripTags(altTitle) || "GitHub Achievement";
    const imageUrl = absoluteGitHubUrl(getHtmlAttribute(imageTag, "src") ?? "");
    const hovercardUrl = getHtmlAttribute(imageTag, "data-hovercard-url");
    const hovercardSlug = hovercardUrl?.match(
      /\/achievements\/([^/"]+)\/detail/i
    )?.[1];
    const imageSlug = slugFromAchievementImage(imageUrl);
    const slug = (
      hovercardSlug ??
      imageSlug ??
      slugFromTitle(title)
    ).toLowerCase();

    if (!slug || !imageUrl) {
      continue;
    }

    achievements.set(slug, {
      slug,
      title,
      description: achievementDescription(slug, title),
      imageUrl,
      url: `${githubProfileUrl}?achievement=${encodeURIComponent(slug)}&tab=achievements`,
    });
  }

  return [...achievements.values()].sort((a, b) =>
    a.title.localeCompare(b.title)
  );
}

async function fetchGitHubAchievements(
  githubId: string,
  token?: string
): Promise<{ githubLogin: string; achievements: GitHubAchievement[] }> {
  const identity = await githubRequest(
    `${GITHUB_API}/user/${encodeURIComponent(githubId)}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }
  );
  if (!identity.ok) {
    throw new Error(`GitHub account lookup error: ${identity.status}`);
  }
  const user: unknown = await identity.json();
  if (
    !user ||
    typeof user !== "object" ||
    !("id" in user) ||
    typeof user.id !== "number" ||
    String(user.id) !== githubId ||
    !("login" in user) ||
    typeof user.login !== "string" ||
    !/^[\w-]+$/.test(user.login)
  ) {
    throw new Error("GitHub account lookup returned an unexpected identity");
  }

  const githubLogin = user.login;
  const profileUrl = `${GITHUB_WEB_URL}/${encodeURIComponent(githubLogin)}`;
  const response = await githubRequest(profileUrl, {
    headers: GITHUB_WEB_HEADERS,
    cache: "no-store",
    redirect: "error",
  });

  if (!response.ok) {
    throw new Error(`GitHub profile fetch error: ${response.status}`);
  }

  const html = await response.text();
  // A login can change or be recycled between the ID lookup and the HTML
  // request. Verify the page identity before attributing even an empty result.
  const identityTag = [...html.matchAll(/<meta\b[^>]*>/gi)].find(
    ([tag]) => getHtmlAttribute(tag, "name") === "octolytics-dimension-user_id"
  );
  if (
    !identityTag ||
    getHtmlAttribute(identityTag[0], "content") !== githubId
  ) {
    throw new Error("GitHub profile identity could not be verified");
  }
  const achievements = parseAchievementsFromProfileHtml(html, profileUrl);

  // The page lists achievements but none parsed: GitHub's markup has changed.
  // Fail loudly so it's recorded as a fetch error rather than cached for hours
  // as "no achievements".
  if (
    achievements.length === 0 &&
    /data-hovercard-type="achievement"|alt="Achievement:/i.test(html)
  ) {
    logGitHubAchievements("error", {
      githubLogin,
      stage: "profile_html_parse",
      error: "Achievements present in profile HTML but none could be parsed",
    });
    throw new Error("GitHub achievement markup could not be parsed");
  }

  logGitHubAchievements("info", {
    githubLogin,
    stage: "profile_html_parse",
    achievementCount: achievements.length,
  });

  return { githubLogin, achievements };
}

function isGitHubAchievement(value: unknown): value is GitHubAchievement {
  return Boolean(
    value &&
    typeof value === "object" &&
    "slug" in value &&
    typeof value.slug === "string" &&
    "title" in value &&
    typeof value.title === "string" &&
    "description" in value &&
    typeof value.description === "string" &&
    "imageUrl" in value &&
    typeof value.imageUrl === "string" &&
    "url" in value &&
    typeof value.url === "string"
  );
}

async function getCachedGitHubAchievements(
  userId: string,
  githubId: string
): Promise<GitHubAchievementsCache | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from("user_github_achievements")
      .select("achievements,synced_at,fetch_error")
      .eq("user_id", userId)
      .eq("github_id", githubId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    const achievements: unknown[] = Array.isArray(data.achievements)
      ? data.achievements
      : [];
    return {
      achievements: achievements.filter(isGitHubAchievement),
      syncedAt: data.synced_at,
      error: data.fetch_error,
    };
  } catch (error) {
    console.error("Error fetching GitHub achievements cache:", error);
    return null;
  }
}

/**
 * Syncs a user's GitHub achievements, using cached data if fresh, or fetching new data if necessary.
 * @param options - Configuration options for the sync operation.
 * @returns The synced achievements cache object.
 */
export async function syncGitHubAchievementsForUser(options: {
  userId: string;
  githubId: string;
  linkedAccountId?: string;
  token?: string;
  force?: boolean;
}): Promise<GitHubAchievementsCache> {
  const { userId, githubId, linkedAccountId, token, force } = options;
  const cached = await getCachedGitHubAchievements(userId, githubId);
  const syncedAt = cached?.syncedAt ? new Date(cached.syncedAt).getTime() : 0;

  if (
    !force &&
    cached &&
    (!cached.error || cached.achievements.length > 0) &&
    Number.isFinite(syncedAt) &&
    Date.now() - syncedAt < ACHIEVEMENT_CACHE_TTL_MS
  ) {
    return cached;
  }

  let fetched: Awaited<ReturnType<typeof fetchGitHubAchievements>>;
  try {
    fetched = await fetchGitHubAchievements(githubId, token);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to sync GitHub achievements";
    logGitHubAchievements("error", {
      userId,
      githubId,
      stage: "sync_failure",
      message,
    });
    // A failed request must not overwrite a successful concurrent refresh or
    // give an empty cache a fresh timestamp.
    return {
      achievements: cached?.achievements ?? [],
      syncedAt: cached?.syncedAt ?? null,
      error: message,
    };
  }

  const { githubLogin, achievements } = fetched;
  const now = new Date().toISOString();
  try {
    const { error } = await supabaseAdmin
      .from("user_github_achievements")
      .upsert(
        {
          user_id: userId,
          github_id: githubId,
          github_login: githubLogin,
          linked_account_id: linkedAccountId ?? null,
          achievements: toDatabaseJson(achievements),
          synced_at: now,
          fetch_error: null,
          updated_at: now,
        },
        { onConflict: "user_id,github_id" }
      );
    if (error) throw new Error(error.message);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to save GitHub achievements";
    logGitHubAchievements("error", {
      userId,
      githubId,
      stage: "cache_write_failure",
      message,
    });
    return { achievements, syncedAt: now, error: message };
  }
  return { achievements, syncedAt: now, error: null };
}
