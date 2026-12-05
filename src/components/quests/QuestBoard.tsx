"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  ArrowUpRight,
  Bug,
  CircleCheckBig,
  Eye,
  Flame,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  Sparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";
import PixelSprite from "@/components/buddy/PixelSprite";
import PixelLoader from "@/components/buddy/PixelLoader";
import type {
  Quest,
  QuestBoard as Board,
  QuestDifficulty,
  QuestFact,
  QuestId,
} from "@/lib/quests/types";

interface BoardResponse {
  board: Board;
  player: string;
  slots: { used: number; max: number };
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; rateLimited: boolean }
  | { status: "ready"; data: BoardResponse };

const ICONS: Record<QuestId, LucideIcon> = {
  "review-queue": Eye,
  "first-review": Eye,
  "land-pr": GitMerge,
  "close-assigned": CircleCheckBig,
  "oss-merge": Globe,
  "steady-commits": GitCommitHorizontal,
  "warm-up": Flame,
  "report-issue": Bug,
};

const TONES: Record<QuestDifficulty, string> = {
  easy: "var(--success)",
  normal: "var(--accent)",
  stretch: "var(--warning)",
};

const TYPE_MS = 24;

function waitingCount(facts: QuestFact[]): number {
  return facts.find((f) => f.kind === "waiting")?.count ?? 0;
}

function recentCount(facts: QuestFact[]): number {
  return facts.find((f) => f.kind === "recent")?.count ?? 0;
}

/** Where on GitHub to go and do the quest. Searches use @me, so no login is needed. */
function githubLink(quest: Quest): string | null {
  const scope = quest.repo ? ` repo:${quest.repo}` : "";
  const search = (path: "pulls" | "issues", q: string) =>
    `https://github.com/${path}?q=${encodeURIComponent(q + scope)}`;
  switch (quest.id) {
    case "review-queue":
      return search("pulls", "is:open is:pr review-requested:@me");
    case "land-pr":
    case "oss-merge":
      return search("pulls", "is:open is:pr author:@me");
    case "close-assigned":
      return search("issues", "is:open is:issue assignee:@me");
    default:
      return null;
  }
}

function graphemes(text: string): string[] {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (!Segmenter) return Array.from(text);
  return Array.from(
    new Segmenter(undefined, { granularity: "grapheme" }).segment(text),
    (s) => s.segment
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Bit types the intro out once per board; instantly under reduced motion. */
function useTypewriter(text: string) {
  const parts = useMemo(() => graphemes(text), [text]);
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(prefersReducedMotion() ? parts.length : 0);
  }, [parts]);

  useEffect(() => {
    if (count >= parts.length) return;
    const id = window.setTimeout(() => setCount((n) => n + 1), TYPE_MS);
    return () => window.clearTimeout(id);
  }, [count, parts.length]);

  const done = count >= parts.length;
  return { shown: done ? text : parts.slice(0, count).join(""), done, count };
}

function BitBubble({ text, label }: { text: string; label: string }) {
  const { shown, done, count } = useTypewriter(text);
  const frame = done ? "idle" : Math.floor(count / 4) % 2 ? "talk" : "idle";
  return (
    <div className="mb-5 flex items-end gap-3">
      <PixelSprite frame={frame} scale={4} className="shrink-0" />
      <div className="px-frame relative min-w-0 flex-1 bg-[var(--card-muted)] px-3.5 py-3">
        <span className="mb-1 block font-pixel text-[9px] uppercase tracking-[0.16em] text-[var(--accent)]">
          {label}
        </span>
        <p className="sr-only">{text}</p>
        {/* The full line holds the bubble's size while the typed one draws over it. */}
        <div
          aria-hidden="true"
          className="grid text-sm leading-relaxed text-[var(--card-foreground)]"
        >
          <span className="invisible col-start-1 row-start-1">{text}</span>
          <span className="col-start-1 row-start-1">
            {shown}
            {!done && (
              <span className="ml-0.5 inline-block h-3.5 w-2 translate-y-0.5 bg-[var(--card-foreground)]" />
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Bit's Quest Board: three quests a week, built from the player's own GitHub
 * backlog. Accepting one adds it to the Quest log as a goal that goal sync
 * already tracks.
 */
export default function QuestBoard() {
  const t = useTranslations("questBoard");
  const format = useFormatter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [pending, setPending] = useState<QuestId | null>(null);
  const [notice, setNotice] = useState<"full" | "error" | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setState({ status: "loading" });
    try {
      let res = await fetch("/api/quests", { cache: "no-store", signal });
      if (res.status === 503) {
        // Another tab is generating this week's board; it lands within seconds.
        const wait = Math.min(Number(res.headers.get("Retry-After")) || 3, 5);
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        res = await fetch("/api/quests", { cache: "no-store", signal });
      }
      if (!res.ok) {
        setState({ status: "error", rateLimited: res.status === 429 });
        return;
      }
      setState({ status: "ready", data: (await res.json()) as BoardResponse });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setState({ status: "error", rateLimited: false });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const titleOf = useCallback(
    (quest: Quest) => quest.title ?? t(`quests.${quest.id}.title`),
    [t]
  );

  async function accept(quest: Quest) {
    if (state.status !== "ready" || pending) return;
    const title = titleOf(quest);
    setPending(quest.id);
    setNotice(null);
    try {
      const res = await fetch("/api/quests/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ questId: quest.id, title }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        goalId?: string;
        alreadyAccepted?: boolean;
        error?: string;
      };
      if (res.ok && body.goalId) {
        const goalId = body.goalId;
        setState((prev) => {
          if (prev.status !== "ready") return prev;
          const { board, slots } = prev.data;
          return {
            status: "ready",
            data: {
              ...prev.data,
              board: {
                ...board,
                accepted: { ...board.accepted, [quest.id]: goalId },
              },
              slots: body.alreadyAccepted
                ? slots
                : { ...slots, used: slots.used + 1 },
            },
          };
        });
        setAnnouncement(t("acceptedAnnouncement", { title }));
        // GoalTracker reloads its goals on this event.
        window.dispatchEvent(new Event("devtrack:sync"));
      } else if (res.status === 409 && body.error === "quest_log_full") {
        setNotice("full");
        setState((prev) =>
          prev.status === "ready"
            ? {
                ...prev,
                data: {
                  ...prev.data,
                  slots: { ...prev.data.slots, used: prev.data.slots.max },
                },
              }
            : prev
        );
      } else {
        setNotice("error");
      }
    } catch {
      setNotice("error");
    } finally {
      setPending(null);
    }
  }

  if (state.status === "loading") {
    return (
      <div className="px-frame px-frame-accent bg-[var(--card)] p-4 sm:p-6">
        <PixelLoader label={t("loading")} className="py-8" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="px-frame px-frame-accent bg-[var(--card)] p-4 sm:p-6">
        <div
          role="alert"
          className="flex flex-col items-center gap-3 py-6 text-center"
        >
          <PixelSprite frame="idle" scale={4} />
          <p className="text-sm text-[var(--muted-foreground)]">
            {state.rateLimited ? t("rateLimited") : t("error")}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="px-btn px-btn-sm"
          >
            {t("retry")}
          </button>
        </div>
      </div>
    );
  }

  const { board, player, slots } = state.data;
  const lead = board.quests[0];
  const intro =
    board.intro ??
    t(`intro.${board.introKey}`, {
      count: lead ? waitingCount(lead.facts) : 0,
      name: player,
    });
  const free = Math.max(0, slots.max - slots.used);
  const due = format.dateTime(new Date(`${board.deadline}T12:00:00Z`), {
    weekday: "long",
    timeZone: "UTC",
  });

  return (
    <div className="px-frame px-frame-accent bg-[var(--card)] p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">
            {t("eyebrow", { week: board.weekNumber })}
          </p>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("title")}
          </h2>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end sm:text-right">
          {board.lastWeek && board.lastWeek.accepted > 0 && (
            <span className="bg-[var(--card-muted)] px-2 py-1 font-pixel text-[10px] uppercase tracking-[0.1em] text-[var(--warning)]">
              {t("lastWeek", board.lastWeek)}{" "}
              <span aria-hidden="true">
                {"★".repeat(board.lastWeek.completed)}
                {"☆".repeat(
                  Math.max(
                    0,
                    board.lastWeek.accepted - board.lastWeek.completed
                  )
                )}
              </span>
            </span>
          )}
          {board.quests.length > 0 && (
            <span className="text-xs text-[var(--muted-foreground)]">
              {t("due", { day: due })}
            </span>
          )}
        </div>
      </div>

      <BitBubble text={intro} label={t("bit")} />

      {board.quests.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">{t("empty")}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-3">
          {board.quests.map((quest) => {
            const Icon = ICONS[quest.id];
            const goalId = board.accepted[quest.id];
            const title = titleOf(quest);
            const why =
              quest.why ??
              t(`quests.${quest.id}.why`, {
                waiting: waitingCount(quest.facts),
                recent: recentCount(quest.facts),
              });
            const link = githubLink(quest);
            const blocked = !goalId && free === 0;
            const frame = goalId
              ? ({ "--px-c": "var(--success)" } as CSSProperties)
              : undefined;
            return (
              <li
                key={quest.id}
                className="px-frame flex min-w-0 flex-col gap-2.5 bg-[var(--card-muted)] p-3.5"
                style={frame}
              >
                <div className="flex items-center justify-between">
                  <Icon
                    className="h-5 w-5 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <span
                    className="px-1.5 py-0.5 font-pixel text-[9px] uppercase tracking-[0.14em]"
                    style={{
                      color: TONES[quest.difficulty],
                      background: `color-mix(in srgb, ${TONES[quest.difficulty]} 15%, transparent)`,
                    }}
                  >
                    {t(`difficulty.${quest.difficulty}`)}
                  </span>
                </div>
                <h3 className="font-pixel text-xs uppercase leading-relaxed tracking-[0.06em] text-[var(--card-foreground)]">
                  {title}
                </h3>
                <p className="text-[13px] leading-snug text-[var(--muted-foreground)]">
                  {why}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--card-foreground)]">
                  <span>
                    {t(`target.${quest.unit}`, { count: quest.target })}
                  </span>
                  {quest.repo && (
                    <span className="break-all text-[var(--muted-foreground)]">
                      {t("inRepo", { repo: quest.repo })}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--accent)]">
                    <Zap className="h-3 w-3" aria-hidden="true" />
                    <span aria-hidden="true">{t("auto")}</span>
                    <span className="sr-only">{t("autoTitle")}</span>
                  </span>
                </p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="whitespace-nowrap font-pixel text-[10px] tracking-[0.1em] text-[var(--warning)]">
                    {quest.xp > 0 ? t("xp", { xp: quest.xp }) : null}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("open")}
                        title={t("open")}
                        className="rounded p-1.5 text-[var(--muted-foreground)] transition hover:text-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                    )}
                    {goalId ? (
                      <span className="px-btn px-btn-sm px-btn-ghost whitespace-nowrap !text-[var(--success)]">
                        {t("accepted")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void accept(quest)}
                        disabled={pending !== null || blocked}
                        aria-label={t("acceptAria", { title })}
                        title={blocked ? t("full") : undefined}
                        className="px-btn px-btn-sm whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {pending === quest.id ? t("accepting") : t("accept")}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {notice && (
        <p role="alert" className="mt-4 text-xs text-[var(--warning)]">
          {notice === "full" ? t("full") : t("acceptError")}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1 ${board.source === "ai" ? "text-[var(--accent)]" : "text-[var(--muted-foreground)]"}`}
        >
          {board.source === "ai" && (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {board.source === "ai" ? t("sourceAi") : t("sourceTemplate")}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
          {t("slots")}
          <span aria-hidden="true" className="inline-flex gap-[3px]">
            {Array.from({ length: slots.max }, (_, i) => (
              <i
                key={i}
                className={`block h-2.5 w-2.5 ${i < slots.used ? "bg-[var(--accent)]" : "bg-[var(--control)]"}`}
              />
            ))}
          </span>
          <span>{t("slotsFree", { count: free })}</span>
        </span>
      </div>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
