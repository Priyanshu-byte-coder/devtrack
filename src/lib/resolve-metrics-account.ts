import "server-only";
import { getAccountToken } from "@/lib/github-accounts";
import { supabaseAdmin } from "@/lib/supabase";

export interface ResolvedGitHubCredentials {
  token: string;
  githubLogin: string;
  githubId: string;
}

/**
 * Resolves a primary or linked GitHub account ID into API credentials.
 * Returns `null` when the linked account row or decrypted token is missing.
 */
export async function resolveGitHubAccountCredentials(
  appUserId: string,
  targetAccountId: string,
  primary: ResolvedGitHubCredentials
): Promise<ResolvedGitHubCredentials | null> {
  if (targetAccountId === primary.githubId) {
    return primary;
  }

  const accountToken = await getAccountToken(appUserId, targetAccountId);
  if (!accountToken) {
    return null;
  }

  const { data: accountRow } = await supabaseAdmin
    .from("user_github_accounts")
    .select("github_login")
    .eq("user_id", appUserId)
    .eq("github_id", targetAccountId)
    .single();

  if (!accountRow?.github_login) {
    return null;
  }

  return {
    token: accountToken,
    githubLogin: accountRow.github_login,
    githubId: targetAccountId,
  };
}
