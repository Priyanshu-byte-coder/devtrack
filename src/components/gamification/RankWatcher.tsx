"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/Link";
import "./rank-watcher.css";

/**
 * Seconds before each question: about a minute in all, slower as it goes.
 * After the last one the watcher stops and says so.
 */
export const ASK_AFTER = [3, 3, 3, 4, 5, 6, 8, 10, 12];
/** "Check again" is one quick look and two follow-ups. */
export const ASK_AGAIN_AFTER = [0, 4, 8];
/** If the refreshed page still has no rank by then, stop promising it. */
const REFRESH_GRACE_S = 10;

const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";
const BLOCKS = 12;

type State = "counting" | "ready" | "late" | "private";

const LABELS = {
  countingTitle: "Counting your year",
  countingText: "Your rank, tier and score show up here by themselves.",
  readyTitle: "Your rank is in",
  readyText: "Putting it on the board…",
  lateTitle: "Your rank isn't ready yet",
  lateText:
    "GitHub is taking its time. Your rank will be here within a few hours.",
  privateTitle: "Your profile is private",
  privateText: "Only public profiles on the leaderboard get a rank.",
  again: "Check again",
  settings: "Open Settings",
};
export type RankWatcherLabels = typeof LABELS;

/**
 * Waits for a new player's rank and refreshes the page when it is there. It
 * asks only while the tab is visible, and a fixed number of times.
 */
export default function RankWatcher({
  board,
  start,
  titleId,
  titleClass = "nd-h2",
  labels = LABELS,
}: {
  board: "all" | "month";
  /** `late` for someone who joined long ago: nothing is being counted now. */
  start: "counting" | "late";
  titleId?: string;
  titleClass?: string;
  labels?: RankWatcherLabels;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>(start);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (start === "late" && run === 0) return;
    const delays = run === 0 ? ASK_AFTER : ASK_AGAIN_AFTER;
    let asked = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    const finish = (next: State) => {
      done = true;
      setState(next);
    };
    const wait = () => {
      if (done || document.hidden) return;
      if (asked >= delays.length) return finish("late");
      timer = setTimeout(ask, delays[asked] * 1000);
    };
    const ask = async () => {
      asked += 1;
      const mine = new AbortController();
      request = mine;
      let answer: unknown = null;
      try {
        const res = await fetch(`/api/leaderboard/me?board=${board}`, {
          signal: mine.signal,
          cache: "no-store",
        });
        // Signed out meanwhile: no later question can succeed.
        if (res.status === 401) answer = "late";
        else if (res.ok) answer = (await res.json()).state;
      } catch {
        // Offline or a bad minute: the next question may work.
      }
      if (mine.signal.aborted) return;
      if (answer === "late" || answer === "private") return finish(answer);
      if (answer !== "ready") return wait();
      finish("ready");
      router.refresh();
      timer = setTimeout(() => setState("late"), REFRESH_GRACE_S * 1000);
    };
    const onVisibility = () => {
      if (done) return;
      clearTimeout(timer);
      request?.abort();
      wait();
    };

    wait();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      done = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [board, start, run, router]);

  return (
    <div className="rank-watch" data-state={state}>
      <div className="rank-watch__blocks" aria-hidden="true">
        {Array.from({ length: BLOCKS }, (_, i) => (
          <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
      </div>
      <div role="status">
        <h2 id={titleId} className={titleClass}>
          {labels[`${state}Title`]}
        </h2>
        <p>{labels[`${state}Text`]}</p>
      </div>
      {state === "late" && (
        <button
          type="button"
          className="nd-btn"
          onClick={() => {
            setState("counting");
            setRun((n) => n + 1);
          }}
        >
          {labels.again}
        </button>
      )}
      {state === "private" && (
        <Link href={SETTINGS_HREF} className="nd-btn">
          {labels.settings}
        </Link>
      )}
    </div>
  );
}
