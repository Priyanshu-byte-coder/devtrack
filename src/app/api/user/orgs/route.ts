import {
  GitHubRateLimitError,
  githubRateLimitResponse,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAllAccounts } from "@/lib/github-accounts";

export const dynamic = "force-dynamic";

interface GitHubOrg {
  login: string;
  id: number;
  avatar_url: string;
}

function getNextPageUrl(linkHeader: string | null): string | null {
  const nextLink = linkHeader
    ?.split(",")
    .map((link) => link.trim())
    .find((link) => /;\s*rel="next"/.test(link));
  return nextLink?.match(/<([^>]+)>/)?.[1] ?? null;
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.githubId || !session?.accessToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    let config = {};
    let allAccounts: any[] = [];

    if (userRow) {
      // Load user settings to get the saved config
      const { data: dbUser, error: dbError } = await supabaseAdmin
        .from("users")
        .select("organizations_config")
        .eq("id", userRow.id)
        .single();

      if (!dbError && dbUser) {
        config = dbUser.organizations_config || {};
      }

      // Get all accounts (primary and linked) to fetch orgs for all of them
      allAccounts = await getAllAccounts(
        {
          token: session.accessToken,
          githubId: session.githubId,
          githubLogin: session.githubLogin || "",
        },
        userRow.id
      );
    } else {
      // Fallback if Supabase is unavailable (or mock login): use active session details
      allAccounts = [
        {
          token: session.accessToken,
          githubId: session.githubId,
          githubLogin: session.githubLogin || "",
          orgs: [
            {
              id: 9999,
              login: "devtrack-org",
              avatarUrl: "https://avatars.githubusercontent.com/u/9919?v=4",
            },
          ],
          hasOrgScope: false,
          mocked: true,
        },
      ];
    }

    const accountsData = await Promise.all(
      allAccounts.map(async (acc) => {
        try {
          if (acc.mocked) {
            return {
              githubId: acc.githubId,
              githubLogin: acc.githubLogin,
              orgs: acc.orgs,
              hasOrgScope: acc.hasOrgScope,
            };
          }
          // Fetch the organizations for this account token
          let nextUrl: string | null =
            "https://api.github.com/user/orgs?per_page=100";
          const orgs: GitHubOrg[] = [];
          let scopesHeader = "";

          while (nextUrl) {
            const res = await githubRequest(nextUrl, {
              headers: {
                Authorization: `Bearer ${acc.token}`,
                Accept: "application/vnd.github+json",
              },
              cache: "no-store",
            });

            if (!res.ok) {
              if (orgs.length > 0 || scopesHeader !== "") {
                break;
              }
              return {
                githubId: acc.githubId,
                githubLogin: acc.githubLogin,
                orgs: [],
                hasOrgScope: false,
              };
            }

            if (!scopesHeader) {
              scopesHeader = res.headers.get("X-OAuth-Scopes") || "";
            }
            orgs.push(...((await res.json()) as GitHubOrg[]));
            nextUrl = getNextPageUrl(res.headers.get("Link"));
          }

          const hasOrgScope = scopesHeader
            .split(",")
            .map((s) => s.trim())
            .includes("read:org");

          return {
            githubId: acc.githubId,
            githubLogin: acc.githubLogin,
            orgs: orgs.map((o) => ({
              id: o.id,
              login: o.login,
              avatarUrl: o.avatar_url,
            })),
            hasOrgScope,
          };
        } catch (err) {
          if (err instanceof GitHubRateLimitError) {
            throw err;
          }
          return {
            githubId: acc.githubId,
            githubLogin: acc.githubLogin,
            orgs: [],
            hasOrgScope: false,
          };
        }
      })
    );

    return NextResponse.json({
      accounts: accountsData,
      config,
    });
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error("Error in /api/user/orgs GET:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const config = body?.config;

    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return NextResponse.json(
        { error: "Invalid configuration" },
        { status: 400 }
      );
    }

    const userRow = await resolveAppUser(session.githubId, session.githubLogin);

    if (!userRow) {
      // Graceful fallback if Supabase is unavailable (e.g. local dev mock login)
      return NextResponse.json({ success: true });
    }

    const { error } = await supabaseAdmin
      .from("users")
      .update({
        organizations_config: config,
        updated_at: new Date().toISOString(),
      })
      .eq("id", userRow.id);

    if (error) {
      console.error("Error updating organizations_config:", error);
      return NextResponse.json(
        { error: "Failed to save configuration" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error("Error in /api/user/orgs POST:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
