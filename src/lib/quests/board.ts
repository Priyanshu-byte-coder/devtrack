import "server-only";
import { checkAiQuota } from "@/lib/ai-quota";
import { supabaseAdmin } from "@/lib/supabase";
import type { AppLocale } from "@/i18n/config";
import { buildCandidates } from "./candidates";
import { generateQuestCopy } from "./generate";
import { fetchQuestSignals } from "./signals";
import {
  storeClaim,
  storeCount,
  storeGet,
  storeRelease,
  storeSet,
} from "./store";
import { pickTemplateQuests, templateIntroKey } from "./template";
import type {
  QuestBoard,
  QuestCandidate,
  QuestFallbackReason,
  QuestId,
} from "./types";
import { previousQuestWeek, questWeek, type QuestWeek } from "./week";

/** Same cap as MAX_GOALS_PER_USER in api/goals/route.ts, which stays the authority. */
export const QUEST_LOG_SLOTS = 5;

const DAY = 86_400;
const BOARD_TTL = 8 * DAY;
const STATS_TTL = 180 * DAY;
const LOCK_TTL = 60;

export const boardKey = (userId: string, week: string) =>
  `quest-board:v1:${userId}:${week}`;
export const statsKey = (week: string) => `quest-board:v1:stats:${week}`;

export class QuestBoardBusyError extends Error {
  constructor() {
    super("Quest board is being generated");
  }
}

function templateBoard(
  week: QuestWeek,
  candidates: QuestCandidate[],
  reason: QuestFallbackReason
): QuestBoard {
  const quests = pickTemplateQuests(candidates);
  return {
    version: 1,
    week: week.key,
    weekNumber: week.number,
    deadline: week.deadline,
    generatedAt: new Date().toISOString(),
    source: "template",
    fallbackReason: reason,
    introKey: templateIntroKey(quests),
    quests,
    accepted: {},
  };
}

/**
 * Picks this week's quests: template unless a key and quota are available
 * and the model's reply passes validation. Never throws for AI reasons.
 */
export async function composeBoard(
  week: QuestWeek,
  candidates: QuestCandidate[],
  ctx: { githubId: string; locale: AppLocale }
): Promise<QuestBoard> {
  if (candidates.length === 0)
    return templateBoard(week, candidates, "no-candidates");
  if (!process.env.GROQ_API_KEY)
    return templateBoard(week, candidates, "no-key");
  if (await checkAiQuota(ctx.githubId))
    return templateBoard(week, candidates, "quota");

  const outcome = await generateQuestCopy(candidates, ctx.locale);
  if (!outcome.ok) {
    console.warn(
      "[quests] using template board",
      outcome.reason,
      outcome.detail ?? ""
    );
    return templateBoard(week, candidates, outcome.reason);
  }

  const byId = new Map(candidates.map((c) => [c.id, c]));
  const quests = outcome.copy.picks.map((pick) => ({
    // Targets, units and repos always come from code, never from the model.
    ...byId.get(pick.id)!,
    title: pick.title,
    why: pick.why,
  }));
  return {
    version: 1,
    week: week.key,
    weekNumber: week.number,
    deadline: week.deadline,
    generatedAt: new Date().toISOString(),
    source: "ai",
    model: outcome.model,
    intro: outcome.copy.intro,
    introKey: templateIntroKey(quests),
    quests,
    accepted: {},
  };
}

/** How last week's board went, judged on the targets it set (not later edits). */
async function scoreWeek(userId: string, week: QuestWeek) {
  const previous = await storeGet<QuestBoard>(boardKey(userId, week.key));
  if (!previous) return undefined;
  const accepted = Object.entries(previous.accepted) as Array<
    [QuestId, string]
  >;
  let completed = 0;
  if (accepted.length > 0) {
    const { data } = await supabaseAdmin
      .from("goals")
      .select("id,current")
      .eq("user_id", userId)
      .in(
        "id",
        accepted.map(([, goalId]) => goalId)
      );
    const current = new Map(
      (data ?? []).map((g) => [g.id, g.current as number])
    );
    for (const [questId, goalId] of accepted) {
      const quest = previous.quests.find((q) => q.id === questId);
      if (quest && (current.get(goalId) ?? 0) >= quest.target) completed += 1;
    }
    if (completed > 0)
      await storeCount(statsKey(week.key), { completed }, STATS_TTL);
  }
  return {
    offered: previous.quests.length,
    accepted: accepted.length,
    completed,
  };
}

export async function getQuestBoard(userId: string, now = new Date()) {
  const week = questWeek(now);
  return {
    week,
    board: await storeGet<QuestBoard>(boardKey(userId, week.key)),
  };
}

async function waitForBoard(key: string): Promise<QuestBoard | null> {
  for (let i = 0; i < 16; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const board = await storeGet<QuestBoard>(key);
    if (board) return board;
  }
  return null;
}

/**
 * This week's board, generated on the first visit of the week and cached for
 * everyone after. At most one generation per player per week, even with two
 * tabs open.
 */
export async function loadQuestBoard(opts: {
  userId: string;
  githubId: string;
  login: string;
  token: string;
  locale: AppLocale;
  now?: Date;
}): Promise<QuestBoard> {
  const now = opts.now ?? new Date();
  const week = questWeek(now);
  const key = boardKey(opts.userId, week.key);

  const cached = await storeGet<QuestBoard>(key);
  if (cached) return cached;

  const lock = `${key}:lock`;
  if (!(await storeClaim(lock, LOCK_TTL))) {
    const board = await waitForBoard(key);
    if (board) return board;
    throw new QuestBoardBusyError();
  }

  try {
    const raced = await storeGet<QuestBoard>(key);
    if (raced) return raced;

    const signals = await fetchQuestSignals(opts.login, opts.token, now);
    const board = await composeBoard(week, buildCandidates(signals), {
      githubId: opts.githubId,
      locale: opts.locale,
    });
    const lastWeek = await scoreWeek(opts.userId, previousQuestWeek(week));
    if (lastWeek) board.lastWeek = lastWeek;

    await storeSet(key, board, BOARD_TTL);
    await storeCount(
      statsKey(week.key),
      {
        boards: 1,
        offered: board.quests.length,
        [board.source]: 1,
        ...(board.fallbackReason
          ? { [`fallback:${board.fallbackReason}`]: 1 }
          : {}),
      },
      STATS_TTL
    );
    return board;
  } finally {
    await storeRelease(lock);
  }
}

export async function saveAcceptedQuest(
  userId: string,
  board: QuestBoard,
  questId: QuestId,
  goalId: string
) {
  const next: QuestBoard = {
    ...board,
    accepted: { ...board.accepted, [questId]: goalId },
  };
  await storeSet(boardKey(userId, board.week), next, BOARD_TTL);
  await storeCount(statsKey(board.week), { accepted: 1 }, STATS_TTL);
  return next;
}

export async function countGoals(userId: string): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from("goals")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  return error ? null : (count ?? 0);
}
