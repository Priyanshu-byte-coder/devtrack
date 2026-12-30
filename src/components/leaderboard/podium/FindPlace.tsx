"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "@/components/Link";
import {
  findPerson,
  gapAhead,
  nth,
  portrait,
  suggest,
  type Crowd,
} from "@/components/leaderboard/people";
import css from "./podium.module.css";

const fmt = new Intl.NumberFormat("en-US");

/**
 * Finds anybody on the whole board, not only in the rows below, and says how
 * far they are from the one ahead.
 */
export default function FindPlace({
  crowd,
  onFind,
}: {
  crowd: Crowd;
  /** Somebody was found; what there is to say about them. */
  onFind: (said: string) => void;
}) {
  const { people, unit, you } = crowd;
  const id = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const [typed, setTyped] = useState("");
  /** Who was asked for. By name: another board has them at another rank, or
      not at all. */
  const [asked, setAsked] = useState("");
  const found = findPerson(people, asked);

  const say = (person: number) =>
    `${person === you ? "You are" : `${people[person][0]} is`} ${nth(person + 1)} of ${fmt.format(people.length)}. ${gapAhead(crowd, person)}`;
  const find = (text: string) => {
    const name = text.trim().replace(/^@+/, "");
    if (!name) return;
    setAsked(name);
    const person = findPerson(people, name);
    if (person >= 0) onFind(say(person));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    find(typed);
  };
  const close = () => {
    // The button that closes goes away: keep the reader where they were.
    status.current?.focus();
    setAsked("");
  };

  return (
    <form
      className={css.find}
      role="search"
      aria-labelledby={`${id}-title`}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        const on = event.target as Element;
        // What has the focus may be about to go away.
        if (on.closest(`.${css.found}`) || status.current?.contains(on))
          close();
        else setAsked("");
      }}
    >
      <h2 id={`${id}-title`}>Where do you stand?</h2>
      {/* The two swap places in the CSS: the card opens above the field. */}
      <div className="nd-field">
        <input
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            // A name picked from the list needs no button.
            const how = (event.nativeEvent as InputEvent).inputType;
            if (!how || how === "insertReplacementText")
              find(event.target.value);
          }}
          list={`${id}-names`}
          aria-label="GitHub username"
          placeholder="GitHub username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
        />
        <button type="submit" className="nd-btn nd-btn-cyan">
          Find
        </button>
      </div>
      <datalist id={`${id}-names`}>
        {suggest(people, typed).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p ref={status} role="status" tabIndex={-1}>
        {found >= 0 ? (
          say(found)
        ) : asked ? (
          <>
            {asked} isn&apos;t on this board.{" "}
            <Link href={`/u/${encodeURIComponent(asked.toLowerCase())}`}>
              See their stats
            </Link>
          </>
        ) : (
          `Find anyone among the ${fmt.format(people.length)}, and see who they have to pass next.`
        )}
      </p>
      {found >= 0 && (
        // A new card for everybody, so that it opens again.
        <div key={people[found][0]} className={css.found}>
          {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized by the URL */}
          <img src={portrait(people[found], 112)} alt="" />
          <p>
            <b>{found === you ? "You" : people[found][0]}</b>
            <span>{`${nth(found + 1)}, ${fmt.format(people[found][2])} ${unit}`}</span>
          </p>
          <nav aria-label={people[found][0]}>
            <Link href={`/u/${people[found][0].toLowerCase()}`}>Profile</Link>
            {found !== you && (
              <Link
                href={`/compare?vs=${encodeURIComponent(people[found][0])}`}
                rel="nofollow"
              >
                Duel
              </Link>
            )}
          </nav>
          <button type="button" onClick={close} aria-label="Close">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M3 3l10 10M13 3L3 13"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
          </button>
        </div>
      )}
      {you >= 0 && found !== you && (
        <button
          type="button"
          className={css.mine}
          onClick={() => {
            status.current?.focus();
            find(people[you][0]);
          }}
        >
          Show me
        </button>
      )}
    </form>
  );
}
