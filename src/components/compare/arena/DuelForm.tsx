"use client";

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import css from "./arena.module.css";
import { face, indexOf, matches, type Fighter } from "./fighters";
import { readNames } from "./names";

type Side = "left" | "right";

/**
 * Two names and a button. Developers on the board are suggested while typing;
 * anyone else on GitHub can be typed in full. Until the page's script runs, the
 * browser sends the names to /compare, which answers the same way.
 */
export default function DuelForm({
  fighters,
  defaultLeft,
  defaultRight,
  defaultError,
  submitLabel = "Fight",
  onName,
  go,
}: {
  fighters: Fighter[];
  defaultLeft: string;
  defaultRight: string;
  defaultError: string | null;
  submitLabel?: string;
  /** Whose name a field holds now, or -1 for nobody on the board. */
  onName?: (side: Side, index: number) => void;
  go: (path: string) => void;
}) {
  const id = useId();
  const [names, setNames] = useState({
    left: defaultLeft,
    right: defaultRight,
  });
  const [open, setOpen] = useState<Side | null>(null);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState(defaultError);

  const write = (side: Side, text: string) => {
    setNames({ ...names, [side]: text });
    setActive(-1);
    setError(null);
    onName?.(side, indexOf(fighters, text));
  };
  const choose = (side: Side, index: number) => {
    write(side, fighters[index].name);
    setOpen(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // From the fields themselves: they may have been filled in before React
    // was listening.
    const typed = new FormData(event.currentTarget);
    const { path, error } = readNames(
      String(typed.get("me")),
      String(typed.get("vs"))
    );
    setError(error ?? null);
    if (path) go(path);
  };

  const field = (side: Side, label: string) => {
    // A complete name needs no suggestions, and they would cover the button.
    const list =
      open === side && indexOf(fighters, names[side]) < 0
        ? matches(fighters, names[side])
        : [];
    const listId = `${id}-${side}`;
    const move = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") setOpen(null);
      if (!list.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const from = active < 0 && step < 0 ? 0 : active;
        setActive((from + step + list.length) % list.length);
      } else if (event.key === "Enter" && active >= 0) {
        event.preventDefault();
        choose(side, list[active]);
      }
    };
    return (
      <div className={css.field}>
        <label htmlFor={`${listId}-name`}>{label}</label>
        <input
          id={`${listId}-name`}
          name={side === "left" ? "me" : "vs"}
          value={names[side]}
          onChange={(event) => {
            write(side, event.target.value);
            setOpen(side);
          }}
          onBlur={() => setOpen(null)}
          onKeyDown={move}
          placeholder="GitHub username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          role="combobox"
          aria-expanded={list.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            active >= 0 ? `${listId}-${active}` : undefined
          }
          aria-describedby={`${id}-hint`}
        />
        <ul
          id={listId}
          role="listbox"
          aria-label="Developers on the board"
          hidden={!list.length}
        >
          {list.map((index, i) => (
            <li
              key={index}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(event) => {
                event.preventDefault();
                choose(side, index);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a small avatar, sized by its address */}
              <img
                src={face(fighters[index].avatar, 64)}
                alt=""
                width={32}
                height={32}
              />
              <span>{fighters[index].name}</span>
              <b>#{index + 1}</b>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <form
      action="/compare"
      onSubmit={submit}
      aria-label="Start a duel"
      className={css.form}
    >
      {field("left", "Player 1")}
      {field("right", "Player 2")}
      <button type="submit" className={css.fightButton}>
        {submitLabel}
      </button>
      <p
        id={`${id}-hint`}
        role={error ? "alert" : undefined}
        className={error ? css.error : css.hint}
      >
        {error ?? "Usernames or profile links. No sign-up needed."}
      </p>
    </form>
  );
}
