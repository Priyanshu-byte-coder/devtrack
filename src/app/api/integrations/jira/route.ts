import { isSafeUrl } from "@/lib/ssrf-protection";

import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { decryptToken } from "@/lib/crypto";
import { JiraIssue, calculateMetrics } from "@/lib/jira-utils";

export const dynamic = "force-dynamic";

// Jira can stall a response just as easily as any other outbound host. Every
// other outbound call in the repo already caps itself (the AI routes use 15 s,
// the webhook helpers use 10 s). Match the webhook budget here.
const JIRA_TIMEOUT_MS = 10_000;

const JIRA_MAX_RESULTS = 50;
const JIRA_FIELDS = [
  "summary",
  "status",
  "created",
  "updated",
  "resolutiondate",
  "assignee",
  "priority",
] as const;

interface JiraApiIssue {
  key?: string;
  fields?: {
    summary?: string;
    status?: {
      name?: string;
      statusCategory?: { key?: string };
    };
    created?: string;
    updated?: string;
    resolutiondate?: string | null;
    assignee?: { displayName?: string } | null;
    priority?: { name?: string } | null;
  };
}

interface JiraCredentials {
  id: string;
  jira_domain: string;
  email: string;
  api_token: string;
  token_iv: string;
  project_key: string | null;
}

async function requireUser(): Promise<{ user: AppUser } | { error: Response }> {
  const session = await getServerSession(authOptions);

  if (!session?.githubId || !session?.githubLogin) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);

  if (!userRow) {
    return {
      error: Response.json({ error: "User not found" }, { status: 404 }),
    };
  }

  return { user: userRow };
}

function validateProjectKey(key: string): boolean {
  const projectKeyRegex = /^[A-Z][A-Z0-9]{0,9}$/;
  return projectKeyRegex.test(key);
}
async function fetchJiraIssues(
  domain: string,
  email: string,
  token: string,
  projectKey?: string
): Promise<JiraIssue[]> {
  const auth = Buffer.from(`${email}:${token}`).toString("base64");
  const headers = {
    Authorization: `Basic ${auth}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  let jql = "project is not EMPTY ORDER BY updated DESC";
  if (projectKey) {
    if (!validateProjectKey(projectKey)) {
      throw new Error("Invalid project key format");
    }
    jql = `project = ${projectKey} ORDER BY updated DESC`;
  }

  // Jira's "enhanced search" endpoint. The classic GET /rest/api/3/search is
  // deprecated and being removed by Atlassian; /search/jql returns the same
  // `issues[]` shape but pages with nextPageToken/isLast instead of
  // startAt/total. One page of the 50 most recently updated issues is enough
  // here: calculateMetrics counts the issues itself and never reads `total`.
  const params = new URLSearchParams({
    jql,
    maxResults: String(JIRA_MAX_RESULTS),
    fields: JIRA_FIELDS.join(","),
  });
  const searchUrl = `https://${domain}/rest/api/3/search/jql?${params.toString()}`;

  if (!(await isSafeUrl(searchUrl))) {
    throw new Error("Invalid or unsafe Jira domain.");
  }

  const response = await fetch(searchUrl, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(JIRA_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Jira API error: ${response.status}`);
  }

  const data = (await response.json()) as { issues?: JiraApiIssue[] } | null;
  const rawIssues = Array.isArray(data?.issues) ? data.issues : [];

  return rawIssues.map((issue) => ({
    key: issue.key ?? "",
    summary: issue.fields?.summary ?? "",
    status: issue.fields?.status?.name ?? "Unknown",
    statusCategory: issue.fields?.status?.statusCategory?.key ?? "new",
    created: issue.fields?.created ?? "",
    updated: issue.fields?.updated ?? "",
    resolved: issue.fields?.resolutiondate ?? null,
    assignee: issue.fields?.assignee?.displayName || null,
    priority: issue.fields?.priority?.name || "Medium",
  }));
}

export async function GET(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { data: credentials, error } = await supabaseAdmin
    .from("jira_credentials")
    .select("*")
    .eq("user_id", result.user.id)
    .eq("is_active", true)
    .limit(1)
    .single();

  if (error || !credentials) {
    return Response.json(
      { error: "No Jira account connected" },
      { status: 404 }
    );
  }

  const cred = credentials as unknown as JiraCredentials;

  let decryptedToken: string;
  try {
    const decrypted = decryptToken(cred.api_token, cred.token_iv);
    if (!decrypted) {
      return Response.json(
        { error: "Failed to decrypt credentials" },
        { status: 500 }
      );
    }
    decryptedToken = decrypted;
  } catch (e) {
    return Response.json(
      { error: "Failed to decrypt credentials" },
      { status: 500 }
    );
  }
  try {
    const issues = await fetchJiraIssues(
      cred.jira_domain,
      cred.email,
      decryptedToken,
      cred.project_key || undefined
    );

    const metrics = calculateMetrics(issues);

    return Response.json({
      metrics,
      recentIssues: issues.slice(0, 10),
    });
  } catch (e) {
    return Response.json(
      { error: "Failed to fetch Jira data" },
      { status: 502 }
    );
  }
}
