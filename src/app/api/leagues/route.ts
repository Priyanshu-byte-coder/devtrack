import { randomBytes } from "node:crypto";
import { createHash } from "node:crypto";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { getMyLeagues } from "@/lib/leagues";
import { stripHtml } from "@/lib/sanitize";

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

export async function GET() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  return Response.json({ leagues: await getMyLeagues(result.user.id) });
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

  const rawName =
    body && typeof body === "object" && "name" in body
      ? (body as { name: unknown }).name
      : null;
  const name = typeof rawName === "string" ? stripHtml(rawName).trim() : "";
  if (!name || name.length > 60) {
    return Response.json(
      { error: "League name must be 1-60 characters" },
      { status: 400 }
    );
  }

  const inviteToken = randomBytes(32).toString("hex");
  const inviteTokenHash = createHash("sha256")
    .update(inviteToken)
    .digest("hex");

  const { data: league, error } = await supabaseAdmin
    .from("leagues")
    .insert({
      name,
      owner_id: result.user.id,
      invite_token_hash: inviteTokenHash,
    })
    .select("id, name")
    .single();

  if (error || !league) {
    return Response.json({ error: "Failed to create league" }, { status: 500 });
  }

  const { error: memberError } = await supabaseAdmin
    .from("league_members")
    .insert({ league_id: league.id, user_id: result.user.id, role: "owner" });

  if (memberError) {
    return Response.json({ error: "Failed to create league" }, { status: 500 });
  }

  // The plaintext invite token is returned once; only its hash is stored.
  return Response.json({ league, inviteToken }, { status: 201 });
}
