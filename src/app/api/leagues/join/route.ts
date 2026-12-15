import { createHash } from "node:crypto";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";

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

export async function POST(req: Request) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const rawToken =
    body && typeof body === "object" && "token" in body
      ? (body as { token: unknown }).token
      : null;
  if (typeof rawToken !== "string" || !rawToken.trim()) {
    return Response.json(
      { error: "Invite token is required" },
      { status: 400 }
    );
  }

  const inviteTokenHash = createHash("sha256")
    .update(rawToken.trim())
    .digest("hex");

  const { data: league } = await supabaseAdmin
    .from("leagues")
    .select("id, name")
    .eq("invite_token_hash", inviteTokenHash)
    .maybeSingle();

  if (!league) {
    return Response.json({ error: "Invite not found" }, { status: 404 });
  }

  const { error } = await supabaseAdmin.from("league_members").insert({
    league_id: league.id,
    user_id: result.user.id,
    role: "member",
  });

  // 23505 = already a member; joining twice is idempotent.
  if (error && error.code !== "23505") {
    return Response.json({ error: "Failed to join league" }, { status: 500 });
  }

  return Response.json({ leagueId: league.id });
}
