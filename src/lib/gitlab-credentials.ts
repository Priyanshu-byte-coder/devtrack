import { decryptToken } from "@/lib/crypto";
import { supabaseAdmin } from "@/lib/supabase";

const GITLAB_TIMEOUT_MS = 10_000;

export interface GitLabIdentity {
  username: string;
}

/**
 * Checks a GitLab.com personal access token against /api/v4/user.
 * Returns the account username, or null when GitLab rejects the token
 * or cannot be reached, so callers never store an unverified token.
 */
export async function validateGitLabToken(
  token: string
): Promise<GitLabIdentity | null> {
  try {
    const response = await fetch("https://gitlab.com/api/v4/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const user = (await response.json()) as { username?: unknown };
    return typeof user.username === "string" && user.username
      ? { username: user.username }
      : null;
  } catch {
    return null;
  }
}

/**
 * The user's stored GitLab token, decrypted, or undefined when they have
 * not connected GitLab or the stored value can no longer be read. Callers
 * treat undefined as "GitHub only", so a revoked or unreadable token never
 * breaks the GitHub data.
 */
export async function getStoredGitLabToken(
  userId: string
): Promise<string | undefined> {
  try {
    const { data, error } = await supabaseAdmin
      .from("gitlab_credentials")
      .select("api_token, token_iv")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return undefined;
    return decryptToken(data.api_token, data.token_iv) ?? undefined;
  } catch {
    return undefined;
  }
}
