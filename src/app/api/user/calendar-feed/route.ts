import { createHash } from "node:crypto";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { generateSecretKey } from "@/lib/webhooks";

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

function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export async function GET() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { data, error } = await supabaseAdmin
    .from("users")
    .select("calendar_feed_secret_hash")
    .eq("id", result.user.id)
    .single();

  if (error) {
    return Response.json(
      { error: "Failed to load calendar feed" },
      { status: 500 }
    );
  }

  return Response.json({ enabled: Boolean(data?.calendar_feed_secret_hash) });
}

// Creates or rotates the feed secret. Only the SHA-256 hash is stored; the
// plaintext is returned once so the client can build the feed URL.
export async function POST() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const secret = generateSecretKey();
  const { error } = await supabaseAdmin
    .from("users")
    .update({ calendar_feed_secret_hash: hashSecret(secret) })
    .eq("id", result.user.id);

  if (error) {
    return Response.json(
      { error: "Failed to save calendar feed" },
      { status: 500 }
    );
  }

  return Response.json({ secret });
}

export async function DELETE() {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { error } = await supabaseAdmin
    .from("users")
    .update({ calendar_feed_secret_hash: null })
    .eq("id", result.user.id);

  if (error) {
    return Response.json(
      { error: "Failed to revoke calendar feed" },
      { status: 500 }
    );
  }

  return Response.json({ success: true });
}
