import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { POST as createGoal } from "@/app/api/goals/route";
import {
  QUEST_LOG_SLOTS,
  boardKey,
  countGoals,
  getQuestBoard,
  saveAcceptedQuest,
} from "@/lib/quests/board";
import { storeClaim, storeRelease } from "@/lib/quests/store";
import type { Quest, QuestBoard } from "@/lib/quests/types";
import { questWeek } from "@/lib/quests/week";

export const dynamic = "force-dynamic";

const MAX_TITLE = 100;

/** Goal fields come from the stored board; the client only names the quest. */
function goalFor(quest: Quest, board: QuestBoard, title: string) {
  return {
    title,
    target: quest.target,
    unit: quest.unit,
    repo: quest.repo,
    recurrence: "none",
    deadline: board.deadline,
    ...(quest.unit === "open_source_prs" ? { category: "open-source" } : {}),
  };
}

async function postGoal(req: Request, body: Record<string, unknown>) {
  const headers = new Headers({ "content-type": "application/json" });
  const cookie = req.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  // Through the goals endpoint itself, so sanitising, the duplicate check,
  // the 5-goal cap and the goal.created webhook all stay in one place.
  const res = await createGoal(
    new Request(new URL("/api/goals", req.url), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    })
  );
  const data = (await res.json().catch(() => ({}))) as {
    goal?: { id: string };
    error?: string;
    code?: string;
  };
  return { status: res.status, data };
}

/** POST /api/quests/accept { questId, title? }: turns a quest into a Quest log goal. */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let input: { questId?: unknown; title?: unknown };
  try {
    input = JSON.parse(await readBoundedText(req, 2048));
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof RequestBodyTooLargeError
            ? "Request too large"
            : "Invalid JSON",
      },
      { status: error instanceof RequestBodyTooLargeError ? 413 : 400 }
    );
  }
  if (!input || typeof input.questId !== "string") {
    return Response.json({ error: "questId is required" }, { status: 400 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  // One accept at a time per player, so two clicks can't both create a goal
  // and the board is read after any accept that came before.
  const week = questWeek(new Date());
  const lock = `${boardKey(user.id, week.key)}:accept`;
  if (!(await storeClaim(lock, 15))) {
    return Response.json(
      { error: "Another quest is being accepted" },
      { status: 409 }
    );
  }
  try {
    const { board } = await getQuestBoard(user.id);
    const quest = board?.quests.find((q) => q.id === input.questId);
    if (!board || !quest) {
      return Response.json(
        { error: "Quest not found on this week's board" },
        { status: 404 }
      );
    }
    const already = board.accepted[quest.id];
    if (already)
      return Response.json({ goalId: already, alreadyAccepted: true });

    const used = await countGoals(user.id);
    if (used !== null && used >= QUEST_LOG_SLOTS) {
      return Response.json({ error: "quest_log_full" }, { status: 409 });
    }

    // Model-written quests carry their own title. Template quests are worded
    // by the client in the player's language; it's still just a goal title.
    const clientTitle =
      typeof input.title === "string"
        ? input.title.trim().slice(0, MAX_TITLE)
        : "";
    const title =
      quest.title ?? (clientTitle || `Quest: ${quest.target} ${quest.unit}`);

    let result = await postGoal(req, goalFor(quest, board, title));
    if (result.status === 400 && result.data.code === "DUPLICATE_TASK_TITLE") {
      const suffix = ` · W${board.weekNumber}`;
      result = await postGoal(
        req,
        goalFor(
          quest,
          board,
          title.slice(0, MAX_TITLE - suffix.length) + suffix
        )
      );
    }
    if (result.status !== 201 || !result.data.goal) {
      return Response.json(
        { error: result.data.error ?? "Failed to create goal" },
        { status: result.status >= 400 ? result.status : 502 }
      );
    }

    await saveAcceptedQuest(user.id, board, quest.id, result.data.goal.id);
    return Response.json({ goalId: result.data.goal.id }, { status: 201 });
  } finally {
    await storeRelease(lock);
  }
}
