import "server-only";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { getUserByGithubId } from "@/lib/supabase";

/** The signed-in person's GitHub login, or null when nobody is signed in. */
export async function getViewerLogin(): Promise<string | null> {
  const session = await getServerSession(authOptions);

  if (typeof session?.githubLogin === "string" && session.githubLogin.trim()) {
    return session.githubLogin;
  }

  if (typeof session?.githubId === "string" && session.githubId.trim()) {
    const user = await getUserByGithubId(session.githubId);
    return user?.github_login ?? null;
  }

  return null;
}
