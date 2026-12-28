import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { encryptToken } from "@/lib/crypto";
import { validateGitLabToken } from "@/lib/gitlab-credentials";

export const dynamic = "force-dynamic";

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

/** Connection status only; the stored token is never returned. */
export async function GET() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { data, error } = await supabaseAdmin
    .from("gitlab_credentials")
    .select("gitlab_username, created_at")
    .eq("user_id", result.user.id)
    .maybeSingle();

  if (error) {
    console.error("Failed to fetch GitLab credentials:", error);
    return Response.json(
      { error: "Failed to fetch GitLab credentials" },
      { status: 500 }
    );
  }

  return Response.json({
    connected: Boolean(data),
    username: data?.gitlab_username ?? null,
    connectedAt: data?.created_at ?? null,
  });
}

export async function POST(req: NextRequest) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { token } = parsed as { token?: unknown };
  if (typeof token !== "string" || !token.trim()) {
    return Response.json(
      { error: "A GitLab personal access token is required" },
      { status: 400 }
    );
  }

  const identity = await validateGitLabToken(token.trim());
  if (!identity) {
    return Response.json(
      {
        error:
          "Could not connect to GitLab with that token. Check it has the read_api scope.",
      },
      { status: 400 }
    );
  }

  const { encrypted, iv } = encryptToken(token.trim());

  const { error } = await supabaseAdmin.from("gitlab_credentials").upsert(
    {
      user_id: result.user.id,
      gitlab_username: identity.username,
      api_token: encrypted,
      token_iv: iv,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    console.error("Failed to save GitLab credentials:", error);
    return Response.json(
      { error: "Failed to save GitLab credentials" },
      { status: 500 }
    );
  }

  return Response.json({ success: true, username: identity.username });
}

export async function DELETE() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { error } = await supabaseAdmin
    .from("gitlab_credentials")
    .delete()
    .eq("user_id", result.user.id);

  if (error) {
    console.error("Failed to delete GitLab credentials:", error);
    return Response.json(
      { error: "Failed to delete GitLab credentials" },
      { status: 500 }
    );
  }

  return Response.json({ success: true });
}
