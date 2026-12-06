import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { getRequestLocale } from "@/i18n/locale";
import {
  QUEST_LOG_SLOTS,
  QuestBoardBusyError,
  countGoals,
  loadQuestBoard,
} from "@/lib/quests/board";

export const dynamic = "force-dynamic";

/** GET /api/quests: this week's quest board, generated on the first visit of the week. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId || !session.githubLogin || !session.accessToken) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  try {
    const [board, used] = await Promise.all([
      loadQuestBoard({
        userId: user.id,
        githubId: session.githubId,
        login: session.githubLogin,
        token: session.accessToken,
        locale: await getRequestLocale(),
      }),
      countGoals(user.id),
    ]);
    return Response.json({
      board,
      player: session.githubLogin,
      slots: { used: used ?? 0, max: QUEST_LOG_SLOTS },
    });
  } catch (error) {
    const limited = githubRateLimitResponse(error);
    if (limited) return limited;
    if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
    if (error instanceof QuestBoardBusyError) {
      return Response.json(
        { error: "Quest board is being generated" },
        { status: 503, headers: { "Retry-After": "5" } }
      );
    }
    console.error("[quests] failed to load board", error);
    return Response.json({ error: "Failed to load quests" }, { status: 502 });
  }
}
