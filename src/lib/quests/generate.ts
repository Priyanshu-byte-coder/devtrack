import "server-only";
import { groqChatCompletion } from "@/lib/groq";
import { localeMetadata, type AppLocale } from "@/i18n/config";
import { UNIT_WORDING, describeFact } from "./candidates";
import { LIMITS, validateQuestCopy, type QuestCopy } from "./validate";
import { QUESTS_PER_BOARD } from "./template";
import type { QuestCandidate, QuestFallbackReason } from "./types";

const SYSTEM_PROMPT = `You are Bit, the pixel mascot of DevTrack, an arcade-style dashboard for developers' GitHub activity. Each week you put quests on the player's quest board.

You will get a list of candidate quests. Code has already checked each one is doable this week and set its target. Your job:
1. Choose exactly the number of quests asked for, by id. Prefer quests that unblock other people (reviews, landing PRs, closing assigned issues, open-source merges) over raw commit counts, and mix difficulties so at least one is easy or normal.
2. For each chosen quest write a short "title" (an arcade-style quest name) and a "why" (one sentence on why it matters this week, using the quest's facts).
3. Write one "intro" line Bit says to open the board. Lead with the most useful fact from one of the quests you chose, with its number or repository: something waiting on the player, or something they did well. Never lead with a zero. Don't describe the board itself.

Rules:
- Only use numbers and repository names that appear in a quest's facts or target. Never invent or estimate a number. Write numbers as Western digits.
- A target is what the player should do this week, not something they have done.
- Copy repository names exactly as given, in Latin letters, whatever language you write in.
- Never use "/" except inside a repository name.
- Don't change targets or units, don't add quests, no links, no markdown, no emoji.
- Voice: cheeky and warm, like an arcade sidekick. Never shame the player.
- Reply with JSON only: {"intro": string, "quests": [{"id": string, "title": string, "why": string}]}`;

export function buildQuestPrompt(
  candidates: QuestCandidate[],
  locale: AppLocale
): string {
  const quests = candidates.map((c) => ({
    id: c.id,
    goal: `${c.target} ${UNIT_WORDING[c.unit]}${c.repo ? ` in ${c.repo}` : ""}`,
    difficulty: c.difficulty,
    facts: c.facts.map(describeFact),
  }));
  return [
    `Choose ${Math.min(QUESTS_PER_BOARD, candidates.length)} quests.`,
    `Write in ${localeMetadata[locale].label}.`,
    `Limits: title ${LIMITS.title} characters, why ${LIMITS.why}, intro ${LIMITS.intro}.`,
    `Candidates:\n${JSON.stringify(quests, null, 2)}`,
  ].join("\n");
}

/**
 * The reply itself is about 250 tokens; the rest is room for reasoning. Keys
 * that can't use Llama fall back to gpt-oss-120b in groq.ts, and its hidden
 * reasoning counts against max_tokens. In test/quests-eval.test.ts, 600 cut
 * off 2 of 3 boards and 2,000 still cut off 2 of 20 at the default reasoning
 * effort; at low effort (#4202) the largest reply was 504. A cut-off reply
 * still falls back to the template board.
 */
const MAX_TOKENS = 4_000;

export type QuestCopyOutcome =
  | { ok: true; copy: QuestCopy; model?: string }
  | { ok: false; reason: QuestFallbackReason; detail?: string };

/** Asks the model to pick and word the quests, then validates the reply. */
export async function generateQuestCopy(
  candidates: QuestCandidate[],
  locale: AppLocale
): Promise<QuestCopyOutcome> {
  let res: Response;
  try {
    res = await groqChatCompletion(
      {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildQuestPrompt(candidates, locale) },
        ],
        max_tokens: MAX_TOKENS,
        temperature: 0.7,
      },
      { signal: AbortSignal.timeout(15_000) }
    );
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, reason: timedOut ? "timeout" : "http" };
  }
  if (!res.ok) return { ok: false, reason: "http", detail: String(res.status) };

  const data = (await res.json().catch(() => null)) as {
    model?: string;
    choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
  } | null;
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === "length")
    return { ok: false, reason: "truncated" };
  const content = choice?.message?.content;
  if (!content) return { ok: false, reason: "invalid", detail: "empty reply" };

  const result = validateQuestCopy(content, candidates);
  if (!result.ok) return { ok: false, reason: "invalid", detail: result.error };
  return { ok: true, copy: result.copy, model: data?.model };
}
