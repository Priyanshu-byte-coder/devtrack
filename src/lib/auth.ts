import { githubRequest } from "@/lib/github-request";
import { type NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { syncGitHubAchievementsForUser } from "./github-achievements";
import { supabaseAdmin, isSupabaseAdminAvailable } from "./supabase";
import { encryptToken } from "./crypto";

const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const SESSION_UPDATE_AGE = 24 * 60 * 60;
const isPlaywrightServer = process.env.PLAYWRIGHT_SERVER_MODE === "start";

const GITHUB_API = "https://api.github.com";
const MOCKATOO_ORIGIN =
  process.env.MOCKATOO_URL ?? "https://app.mockatoo.globalunderdog.com";
const useMockGitHub =
  process.env.NODE_ENV !== "production" || process.env.MOCKATOO_E2E === "true";

function mockGitHubProvider() {
  const github = `${MOCKATOO_ORIGIN}/github/api/v3`;
  return {
    id: "github",
    name: "GitHub",
    type: "oauth" as const,
    clientId: process.env.GITHUB_ID ?? "",
    clientSecret: process.env.GITHUB_SECRET ?? "",
    authorization: {
      url: `${MOCKATOO_ORIGIN}/github/login/oauth/authorize`,
      params: { scope: "read:user user:email repo read:discussion read:org" },
    },
    token: { url: `${MOCKATOO_ORIGIN}/github/login/oauth/access_token` },
    profile(profile: {
      id: number;
      login: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    }) {
      return {
        id: String(profile.id),
        name: profile.name ?? profile.login,
        email: profile.email,
        image: profile.avatar_url,
      };
    },
    userinfo: {
      url: `${github}/user`,
      async request({ client, tokens }) {
        const profile = await client.userinfo(tokens.access_token ?? "");
        if (!profile.email) {
          const res = await fetch(`${github}/user/emails`, {
            headers: { Authorization: `token ${tokens.access_token}` },
          });
          if (res.ok) {
            const emails: { email: string; primary: boolean }[] =
              await res.json();
            profile.email = (emails.find((email) => email.primary) ?? emails[0])
              ?.email;
          }
        }
        return profile;
      },
    },
  };
}
// Re-validate the stored GitHub token at most once every 24 hours per session.
// Catches revocations within a reasonable window without adding per-request latency.
// Without this check a revoked token silently continues for up to 30 days (JWT lifetime).
const TOKEN_VALIDATION_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * New accounts start public and on the leaderboard (the sign-in page says
 * so, and the dashboard shows a one-time "Hide me" banner). Accounts that
 * existed before keep whatever they chose. Never throws: a failure here
 * only means the account starts private, as it used to.
 */
async function isFirstSignIn(githubId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin
      .from("users")
      .select("id")
      .eq("github_id", githubId)
      .maybeSingle();
    return !error && !data;
  } catch {
    return false;
  }
}

async function enrolNewPlayer(userId: string, login: string) {
  try {
    const { error } = await supabaseAdmin
      .from("users")
      .update({
        is_public: true,
        public_since: new Date().toISOString(),
        leaderboard_opt_in: true,
      })
      .eq("id", userId);
    if (error) {
      console.error("[auth] Could not enrol new player:", error.code);
      return;
    }
    // Mark the boards outdated so the refresh job adds them, and tell search
    // engines about the new public profile.
    const [{ clearLeaderboardCache }, { submitToIndexNow }] = await Promise.all(
      [import("@/lib/leaderboard"), import("@/lib/indexnow")]
    );
    await clearLeaderboardCache();
    void submitToIndexNow([`/u/${login.toLowerCase()}`]);
  } catch (error) {
    console.error("[auth] New player enrolment failed (non-fatal):", error);
  }
}

export const authOptions: NextAuthOptions = {
  // Playwright runs on plain HTTP (127.0.0.1) and relies on the default
  // `next-auth.session-token` cookie name. If NextAuth infers HTTPS via
  // forwarded headers, it may switch to secure cookie prefixes and the E2E
  // session cookie won't be read. Force non-secure cookies in this mode.
  ...(isPlaywrightServer ? { useSecureCookies: false } : {}),
  providers: [
    useMockGitHub
      ? mockGitHubProvider()
      : GitHubProvider({
          clientId: process.env.GITHUB_ID ?? "",
          clientSecret: process.env.GITHUB_SECRET ?? "",
          authorization: {
            params: {
              scope: "read:user user:email repo read:discussion read:org",
            },
          },
        }),
  ],
  pages: {
    signIn: "/auth/signin",
  },
  // Use NextAuth's default cookie behavior (secure cookies on HTTPS deployments),
  // which keeps Playwright E2E (http://127.0.0.1) aligned with the default
  // `next-auth.session-token` cookie name.
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE,
    updateAge: SESSION_UPDATE_AGE,
  },
  jwt: {
    maxAge: SESSION_MAX_AGE,
  },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider === "github" && profile) {
        const p = profile as { id: number; login: string; email?: string };

        if (!isSupabaseAdminAvailable) {
          console.warn(
            "signIn: supabaseAdmin is not configured; skipping DB upsert. " +
              "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local."
          );
          return true;
        }

        try {
          // Checked before the upsert, which can't tell insert from update.
          const firstSignIn = await isFirstSignIn(String(p.id));

          let { data: user, error: upsertError } = await supabaseAdmin
            .from("users")
            .upsert(
              {
                github_id: String(p.id),
                github_login: p.login,
                email: p.email || null,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "github_id" }
            )
            .select("id")
            .single();

          // If the email column does not exist yet (migration pending),
          // PostgREST returns a 42703 error. Fallback to upsert without email.
          if (
            upsertError &&
            (upsertError as { code?: string }).code === "42703"
          ) {
            const fallback = await supabaseAdmin
              .from("users")
              .upsert(
                {
                  github_id: String(p.id),
                  github_login: p.login,
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "github_id" }
              )
              .select("id")
              .single();
            user = fallback.data;
            upsertError = fallback.error;
          }

          if (upsertError) {
            console.error("[auth] Supabase upsert error:", upsertError);
          }

          if (firstSignIn && user?.id) {
            await enrolNewPlayer(user.id, p.login);
          }

          if (user?.id && account.access_token) {
            if (/^[a-f0-9]{64}$/i.test(process.env.ENCRYPTION_KEY ?? "")) {
              const encrypted = encryptToken(account.access_token);
              const { error: tokenError } = await supabaseAdmin
                .from("user_tokens")
                .upsert({
                  user_id: user.id,
                  encrypted_token: encrypted.encrypted,
                  token_iv: encrypted.iv,
                  updated_at: new Date().toISOString(),
                });
              if (tokenError)
                console.error(
                  "[auth] Background sync token could not be stored",
                  tokenError.code
                );
            }
            try {
              await syncGitHubAchievementsForUser({
                userId: user.id,
                githubLogin: p.login,
                token: account.access_token,
                force: true,
              });
            } catch (error) {
              console.error("[auth] GitHub achievements sync failed:", error);
            }
          }
        } catch (error) {
          // Database failures must not block sign-in — the user is authenticated
          // by GitHub; local sync is best-effort.
          console.error("[auth] signIn callback error (non-fatal):", error);
        }
      }
      return true;
    },
    async jwt({ token, account, profile, user }) {
      // account is only populated on the initial sign-in; all subsequent JWT
      // refreshes arrive here with account === undefined.
      if (account?.access_token) {
        token.accessToken = account.access_token;
        // Record when we first obtained and validated this token so we know
        // when the next liveness check is due.
        token.accessTokenValidatedAt = Date.now();
      } else if (user && (user as any).accessToken) {
        token.accessToken = (user as any).accessToken;
        token.accessTokenValidatedAt = Date.now();
      }
      if (profile) {
        const p = profile as { id: number; login: string };
        token.githubId = String(p.id);
        token.githubLogin = p.login;
      } else if (user) {
        token.githubId = user.id;
        token.githubLogin = (user as any).login || "mock-user";
      }

      // Periodic token liveness check: if more than TOKEN_VALIDATION_INTERVAL_MS
      // has elapsed since the last successful validation, hit GET /user with the
      // stored token. A 401 response means the user has revoked access via GitHub
      // Settings — flag the token so the dashboard can force re-authentication.
      if (
        !account &&
        typeof token.accessToken === "string" &&
        typeof token.accessTokenValidatedAt === "number" &&
        !token.error &&
        Date.now() - token.accessTokenValidatedAt > TOKEN_VALIDATION_INTERVAL_MS
      ) {
        try {
          const res = await githubRequest(`${GITHUB_API}/user`, {
            headers: { Authorization: `Bearer ${token.accessToken}` },
            cache: "no-store",
          });
          if (res.status === 401) {
            // Explicit revocation: mark the session for forced sign-out.
            token.error = "TokenRevoked";
          } else if (res.ok) {
            // Only advance the timestamp on a confirmed-good response; transient
            // errors (429, 5xx) should be retried on the next request, not cached
            // as a successful validation.
            token.accessTokenValidatedAt = Date.now();
          }
          // Non-401 non-ok responses (rate limit, server error) are intentionally
          // left without updating accessTokenValidatedAt so the next request retries.
        } catch (e) {
          // Network failures during validation are not treated as revocation.
          // The check will be retried on the next request.
        }
      }

      return token;
    },
    async session({ session, token }) {
      // Provider credentials remain inside the encrypted, HttpOnly JWT.
      // Never return them from /api/auth/session.
      if (typeof token.githubId === "string") session.githubId = token.githubId;
      if (typeof token.githubLogin === "string")
        session.githubLogin = token.githubLogin;
      // Surface the revocation flag so pages can redirect to re-authentication.
      if (token.error === "TokenRevoked") session.error = "TokenRevoked";
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
