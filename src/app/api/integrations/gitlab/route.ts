import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { encryptToken } from "@/lib/crypto";
import { verifyGitLabToken } from "@/lib/gitlab";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { getServerSession } from "@/lib/server-session";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

async function requireUser(): Promise<{ user: AppUser } | { error: Response }> {
  const session = await getServerSession(authOptions);

  if (!session?.githubId || !session?.githubLogin) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return {
      error: Response.json({ error: "User not found" }, { status: 404 }),
    };
  }

  return { user };
}

/** Whether a GitLab account is connected. The token is never returned. */
export async function GET() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { data, error } = await supabaseAdmin
    .from("gitlab_credentials")
    .select("gitlab_username, created_at")
    .eq("user_id", result.user.id)
    .maybeSingle();

  if (error) {
    console.error("Failed to read GitLab connection:", error);
    return Response.json(
      { error: "Failed to read GitLab connection" },
      { status: 500 }
    );
  }

  return Response.json(
    data
      ? {
          connected: true,
          username: data.gitlab_username,
          connectedAt: data.created_at,
        }
      : { connected: false }
  );
}

/** Saves a GitLab.com personal access token after checking it with GitLab. */
export async function POST(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const token =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as { token?: unknown }).token
      : undefined;
  const trimmed = typeof token === "string" ? token.trim() : "";
  if (!/^\S{1,255}$/.test(trimmed)) {
    return Response.json({ error: "A token is required" }, { status: 400 });
  }

  const gitlabUser = await verifyGitLabToken(trimmed);
  if (!gitlabUser) {
    return Response.json(
      {
        error: "GitLab did not accept this token. It needs the read_api scope.",
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  try {
    const { encrypted, iv } = encryptToken(trimmed);
    const { error } = await supabaseAdmin.from("gitlab_credentials").upsert(
      {
        user_id: result.user.id,
        gitlab_user_id: gitlabUser.id,
        gitlab_username: gitlabUser.username,
        access_token: encrypted,
        token_iv: iv,
        created_at: now,
        updated_at: now,
      },
      { onConflict: "user_id" }
    );
    if (error) throw error;
  } catch (error) {
    console.error("Failed to save GitLab connection:", error);
    return Response.json(
      { error: "Failed to save GitLab connection" },
      { status: 500 }
    );
  }

  return Response.json({
    connected: true,
    username: gitlabUser.username,
    connectedAt: now,
  });
}

/** Disconnects GitLab and deletes the stored token. */
export async function DELETE() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { error } = await supabaseAdmin
    .from("gitlab_credentials")
    .delete()
    .eq("user_id", result.user.id);

  if (error) {
    console.error("Failed to delete GitLab connection:", error);
    return Response.json(
      { error: "Failed to delete GitLab connection" },
      { status: 500 }
    );
  }

  return Response.json({ connected: false });
}
