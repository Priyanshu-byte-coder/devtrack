"use client";

import { useId } from "react";
import { useDuelForm } from "@/components/compare/useDuelForm";

/** Two names and a button: opens the head-to-head. */
export default function DuelForm() {
  const { left, setLeft, right, setRight, error, submit } = useDuelForm();
  const hintId = useId();

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void
  ) => (
    <label className="nd-field">
      <input
        aria-label={`${label}: GitHub username`}
        aria-describedby={hintId}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Start a duel" className="lp-versus">
      {field("Player one", left, setLeft)}
      {field("Player two", right, setRight)}
      <button type="submit" className="nd-btn">
        Start the duel
      </button>
      <p
        id={hintId}
        role={error ? "alert" : undefined}
        className="nd-note"
        data-error={error ? true : undefined}
      >
        {error ?? "Any two GitHub usernames. No sign-up needed."}
      </p>
    </form>
  );
}
