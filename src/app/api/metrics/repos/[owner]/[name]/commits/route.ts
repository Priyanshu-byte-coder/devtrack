import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { GITHUB_API } from "@/lib/github";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAccountToken } from "@/lib/github-accounts";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const MAX_COMMIT_PAGES = 5;
const COMMITS_PER_PAGE = 100;

// The owner and the name each become one segment of a GitHub API path.
// Looser than isValidRepoFullName on purpose: managed users ("jane_acme") and
// old logins ending in "-" own real repositories.
const PATH_SEGMENT_RE = /^(?!\.{1,2}$)[\w.-]{1,100}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; name: string }> }
) {
  const { owner, name } = await params;

  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!PATH_SEGMENT_RE.test(owner) || !PATH_SEGMENT_RE.test(name)) {
    return Response.json({ error: "Invalid repository name" }, { status: 400 });
  }

  const repoFullName = `${owner}/${name}`;
  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }

  let token = session.accessToken;
  let authorLogin = session.githubLogin;

  if (
    parsed.accountId &&
    !parsed.isCombined &&
    parsed.accountId !== session.githubId
  ) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const accountToken = await getAccountToken(userRow.id, parsed.accountId);
    if (!accountToken) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    token = accountToken;
    const { data: accountRow } = await supabaseAdmin
      .from("user_github_accounts")
      .select("github_login")
      .eq("user_id", userRow.id)
      .eq("github_id", parsed.accountId)
      .single();
    if (accountRow?.github_login) {
      authorLogin = accountRow.github_login;
    }
  }

  const since = new Date();
  since.setDate(since.getDate() - 90);
  const sinceStr = since.toISOString();

  try {
    const commitsUrl = new URL(`${GITHUB_API}/repos/${repoFullName}/commits`);
    commitsUrl.search = new URLSearchParams({
      author: authorLogin,
      since: sinceStr,
      per_page: String(COMMITS_PER_PAGE),
    }).toString();

    const timestamps: string[] = [];

    // Follow GitHub's next-page signal without trusting the Link URL itself,
    // so bearer tokens are only ever sent to the constructed API endpoint.
    for (let page = 1; page <= MAX_COMMIT_PAGES; page++) {
      if (page > 1) commitsUrl.searchParams.set("page", String(page));

      let res: Response;
      let pageCommits: unknown;
      try {
        res = await githubRequest(commitsUrl.toString(), {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
          },
          cache: "no-store",
        });

        if (!res.ok) {
          if (page === 1) {
            return Response.json(
              { error: "GitHub API error" },
              { status: res.status }
            );
          }
          break;
        }

        pageCommits = await res.json();
      } catch (error) {
        if (page === 1) throw error;
        break;
      }

      if (!Array.isArray(pageCommits)) {
        if (page === 1) throw new Error("Invalid GitHub commits response");
        break;
      }

      for (const c of pageCommits as Array<{
        commit: { author: { date: string } };
      }>) {
        timestamps.push(c.commit.author.date);
      }

      const link = res.headers?.get("link");
      if (
        pageCommits.length < COMMITS_PER_PAGE ||
        !link ||
        !/;\s*rel="next"/.test(link)
      ) {
        break;
      }
    }

    const heatmapData: Record<string, number> = {};
    for (const ts of timestamps) {
      const dateKey = ts.split("T")[0];
      heatmapData[dateKey] = (heatmapData[dateKey] || 0) + 1;
    }

    return Response.json({ heatmapData, timestamps });
  } catch (error) {
    const rateLimitRes = githubRateLimitResponse(error);
    if (rateLimitRes) return rateLimitRes;

    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
