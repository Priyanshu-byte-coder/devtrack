import { randomBytes, createHash } from "node:crypto";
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

// Rotating overwrites the stored hash, which revokes the previous invite
// link immediately. Non-owners get the same 404 as a missing league.
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { id } = await params;

  const { data: league } = await supabaseAdmin
    .from("leagues")
    .select("id, owner_id")
    .eq("id", id)
    .maybeSingle();

  if (!league || league.owner_id !== result.user.id) {
    return Response.json({ error: "League not found" }, { status: 404 });
  }

  const inviteToken = randomBytes(32).toString("hex");
  const inviteTokenHash = createHash("sha256")
    .update(inviteToken)
    .digest("hex");

  const { error } = await supabaseAdmin
    .from("leagues")
    .update({ invite_token_hash: inviteTokenHash })
    .eq("id", id);

  if (error) {
    return Response.json(
      { error: "Failed to rotate invite link" },
      { status: 500 }
    );
  }

  return Response.json({ inviteToken });
}
