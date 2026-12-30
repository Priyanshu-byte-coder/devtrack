"use client";

import { useEffect, useId } from "react";
import type { Side } from "@/lib/duel";
import { corners } from "./corners";
import { useDuelForm } from "./useDuelForm";

/** Start a duel from two GitHub usernames or profile links. */
export default function RematchForm({
  defaultLeft = "",
  defaultRight = "",
  submitLabel = "Fight",
}: {
  defaultLeft?: string;
  defaultRight?: string;
  submitLabel?: string;
}) {
  const id = useId();
  const { left, setLeft, right, setRight, error, submit } = useDuelForm(
    defaultLeft,
    defaultRight
  );

  // The towers behind the form light up as the names are typed.
  useEffect(() => {
    corners.left = left;
    corners.right = right;
  }, [left, right]);

  const field = (
    side: Side,
    label: string,
    value: string,
    set: (v: string) => void
  ) => (
    <label className="nd-field cmp-field" data-side={side}>
      <span className="cmp-field__label">{label}</span>
      <input
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder="github-username"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-describedby={`${id}-hint`}
        aria-invalid={error ? true : undefined}
      />
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Start a duel" className="cmp-form">
      {field("left", "Player 1", left, setLeft)}
      <span aria-hidden="true" className="cmp-vs">
        VS
      </span>
      {field("right", "Player 2", right, setRight)}
      <button type="submit" className="nd-btn">
        {submitLabel}
      </button>
      <p
        id={`${id}-hint`}
        role={error ? "alert" : undefined}
        className="nd-note"
        data-error={error ? "" : undefined}
      >
        {error ?? "GitHub username or profile link. No sign-up needed."}
      </p>
    </form>
  );
}
