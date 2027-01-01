import { isSafeUrl } from "@/lib/ssrf-protection";

import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { encryptToken } from "@/lib/crypto";
import { upstashRateLimitFixedWindow } from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

// Same budget as the sibling Jira route. Without it a slow Atlassian probe
// held the serverless worker open until the platform killed it.
const JIRA_TIMEOUT_MS = 10_000;

interface JiraCredentialsInput {
  jiraDomain: string;
  email: string;
  apiToken: string;
  projectKey?: string;
}

function validateJiraDomain(domain: string): boolean {
  const domainRegex = /^[a-zA-Z0-9][-a-zA-Z0-9]*\.atlassian\.net$/;
  return domainRegex.test(domain);
}

function validateProjectKey(key: string): boolean {
  const projectKeyRegex = /^[A-Z][A-Z0-9]{0,9}$/;
  return projectKeyRegex.test(key);
}
async function testJiraConnection(
  domain: string,
  email: string,
  token: string
): Promise<boolean> {
  const url = `https://${domain}/rest/api/3/myself`;
  if (!(await isSafeUrl(url))) {
    return false;
  }
  const auth = Buffer.from(`${email}:${token}`).toString("base64");
  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(JIRA_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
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

export async function GET(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { data: credentials, error } = await supabaseAdmin
    .from("jira_credentials")
    .select("id, jira_domain, email, project_key, is_active, created_at")
    .eq("user_id", result.user.id);

  if (error) {
    console.error("Failed to fetch Jira credentials:", error);
    return Response.json(
      { error: "Failed to fetch Jira credentials" },
      { status: 500 }
    );
  }

  return Response.json({ credentials: credentials ?? [] });
}

export async function POST(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch (e) {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // JSON like null or [] parses fine but is not a credentials object.
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { jiraDomain, email, apiToken, projectKey } = parsed as Partial<
    Record<keyof JiraCredentialsInput, unknown>
  >;

  if (!jiraDomain || !email || !apiToken) {
    return Response.json({ error: "Missing required fields" }, { status: 400 });
  }

  // A regex test or template string coerces an array to a string, so a
  // wrong-typed value could pass validation and be stored as-is.
  if (
    typeof jiraDomain !== "string" ||
    typeof email !== "string" ||
    typeof apiToken !== "string" ||
    (projectKey != null && typeof projectKey !== "string")
  ) {
    return Response.json(
      { error: "jiraDomain, email, apiToken and projectKey must be strings" },
      { status: 400 }
    );
  }

  if (!validateJiraDomain(jiraDomain)) {
    return Response.json(
      { error: "Invalid Jira domain format" },
      { status: 400 }
    );
  }

  if (projectKey && !validateProjectKey(projectKey)) {
    return Response.json(
      {
        error:
          "Invalid project key format (use uppercase letters and numbers, e.g. PROJ)",
      },
      { status: 400 }
    );
  }
  // Each attempt tries a credential against Atlassian from our servers.
  const limit = await upstashRateLimitFixedWindow({
    key: `jira-credentials:${result.user.id}`,
    limit: 5,
    windowSeconds: 10 * 60,
  });
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many attempts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfter ?? 600) },
      }
    );
  }

  const valid = await testJiraConnection(jiraDomain, email, apiToken);
  if (!valid) {
    return Response.json(
      { error: "Could not connect to Jira with provided credentials" },
      { status: 400 }
    );
  }

  const { encrypted, iv } = encryptToken(apiToken);

  try {
    const { error } = await supabaseAdmin.from("jira_credentials").upsert(
      {
        user_id: result.user.id,
        jira_domain: jiraDomain,
        email,
        api_token: encrypted,
        token_iv: iv,
        project_key: projectKey || null,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (error) throw error;
  } catch (error) {
    console.error("Failed to save Jira credentials:", error);
    return Response.json(
      { error: "Failed to save Jira credentials" },
      { status: 500 }
    );
  }

  return Response.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { searchParams } = new URL(req.url);
  const credentialId = searchParams.get("id");

  try {
    const query = supabaseAdmin.from("jira_credentials").delete();
    const { error } = credentialId
      ? await query.eq("id", credentialId).eq("user_id", result.user.id)
      : await query.eq("user_id", result.user.id);
    if (error) throw error;
  } catch (error) {
    console.error("Failed to delete Jira credentials:", error);
    return Response.json(
      { error: "Failed to delete Jira credentials" },
      { status: 500 }
    );
  }

  return Response.json({ success: true });
}
