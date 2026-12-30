import { githubRequest } from "@/lib/github-request";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { getServerSession } from "@/lib/server-session";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { encryptToken } from "@/lib/crypto";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";
import { supabaseAdmin } from "@/lib/supabase";

interface GitHubTokenResponse {
  access_token?: string;
}

interface GitHubUserResponse {
  id: number;
  login: string;
}

function buildSettingsRedirect(
  errorOrSuccess: string,
  value: string,
  requestOrigin?: string
): URL {
  const baseUrl =
    process.env.NEXTAUTH_URL || requestOrigin || "http://localhost:3000";
  const url = new URL("/dashboard/settings", baseUrl);
  url.searchParams.set(errorOrSuccess, value);
  return url;
}

/**
 * Exchanges the OAuth code for an access token. Returns null when GitHub
 * refuses the code, the request fails, or GitHub answers with something
 * other than JSON (an HTML error page during an outage), so every failure
 * reaches Settings as `token_exchange_failed` instead of a bare 500.
 */
async function exchangeCode(
  code: string,
  requestOrigin?: string
): Promise<string | null> {
  const baseUrl =
    process.env.NEXTAUTH_URL || requestOrigin || "http://localhost:3000";
  const redirectUri = `${baseUrl}/api/auth/link-github/callback`;
  try {
    const tokenResponse = await githubRequest(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
        },
        body: new URLSearchParams({
          client_id: process.env.GITHUB_ID ?? "",
          client_secret: process.env.GITHUB_SECRET ?? "",
          code,
          redirect_uri: redirectUri,
        }),
        cache: "no-store",
      }
    );
    const tokenData = (await tokenResponse.json()) as GitHubTokenResponse;
    return tokenData.access_token ?? null;
  } catch {
    return null;
  }
}

type ProfileResult =
  | { profile: GitHubUserResponse }
  | { error: "rate_limited" | "github_profile_failed" };

/**
 * Reads the account being linked. githubRequest throws GitHubRateLimitError
 * for a rate-limited api.github.com request rather than returning the 403 or
 * 429, so the rate limit is recognised from the error as well as the status.
 */
async function fetchProfile(accessToken: string): Promise<ProfileResult> {
  try {
    const profileResponse = await githubRequest("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    });

    if (!profileResponse.ok) {
      return {
        error:
          profileResponse.status === 403
            ? "rate_limited"
            : "github_profile_failed",
      };
    }

    return { profile: (await profileResponse.json()) as GitHubUserResponse };
  } catch (err) {
    return {
      error:
        err instanceof GitHubRateLimitError
          ? "rate_limited"
          : "github_profile_failed",
    };
  }
}

export async function GET(req: NextRequest) {
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");

  const cookieStore = await cookies();
  const stateCookie = cookieStore.get("link_github_state")?.value;

  if (!stateCookie || !state || stateCookie !== state) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "invalid_state"),
      { status: 302 }
    );
  }

  const session = await getServerSession(authOptions);

  if (!session?.githubId) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "unauthorized"),
      { status: 302 }
    );
  }

  // Verify the state was generated for this session's user.
  // The state format is `<nonce>.<githubId>` (set in the initiation handler).
  // Without this check, an attacker who places their state cookie on a
  // victim's browser can trick the callback into linking the attacker's
  // secondary GitHub account to the victim's devtrack profile.
  const embeddedGithubId = state.split(".").slice(1).join(".");
  if (!embeddedGithubId || embeddedGithubId !== session.githubId) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "invalid_state"),
      { status: 302 }
    );
  }

  // GitHub redirects back with `error` and no `code` when the user presses
  // Cancel (`access_denied`) or the request is rejected; there is nothing to
  // exchange then.
  const oauthError = req.nextUrl.searchParams.get("error");
  if (oauthError || !code) {
    return NextResponse.redirect(
      buildSettingsRedirect(
        "error",
        oauthError === "access_denied"
          ? "oauth_cancelled"
          : "token_exchange_failed"
      ),
      { status: 302 }
    );
  }

  const accessToken = await exchangeCode(code, req.nextUrl.origin);

  if (!accessToken) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "token_exchange_failed"),
      { status: 302 }
    );
  }

  const profileResult = await fetchProfile(accessToken);

  if ("error" in profileResult) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", profileResult.error),
      { status: 302 }
    );
  }

  const { profile } = profileResult;

  if (String(profile.id) === session.githubId) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "cannot_link_primary_account"),
      { status: 302 }
    );
  }

  const { data: user, error: userError } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("github_id", session.githubId)
    .single();

  if (userError || !user) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "user_not_found"),
      { status: 302 }
    );
  }

  const { encrypted, iv } = encryptToken(accessToken);

  const { error: insertError } = await supabaseAdmin
    .from("user_github_accounts")
    .insert({
      user_id: user.id,
      github_id: String(profile.id),
      github_login: profile.login,
      access_token_encrypted: encrypted,
      access_token_iv: iv,
    });

  if (insertError?.code === "23505") {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "already_linked"),
      { status: 302 }
    );
  }

  if (insertError) {
    return NextResponse.redirect(
      buildSettingsRedirect("error", "insert_failed"),
      { status: 302 }
    );
  }

  await Promise.all([
    invalidateUserMetricsCache(user.id),
    invalidateUserMetricsCache(session.githubId),
  ]);

  const response = NextResponse.redirect(
    buildSettingsRedirect("success", "account_linked"),
    { status: 302 }
  );
  response.cookies.set("link_github_state", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
