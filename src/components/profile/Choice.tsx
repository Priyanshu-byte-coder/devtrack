"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import "./studio.css";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  /** Shown above the label. */
  picture?: ReactNode;
  /** Its own colour; the group's when left out. */
  line?: string;
}

/**
 * Pick one of a few. Real radio buttons underneath, so arrow keys and screen
 * readers work as they do everywhere else. `look` is a class for the group;
 * without one it is a row of chips.
 */
export default function Choice<T extends string>({
  name,
  options,
  value,
  onChange,
  line,
  look = "pf-choice",
}: {
  name: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  line?: string;
  look?: string;
}) {
  const group = useId();
  return (
    <div role="radiogroup" aria-label={name} className={look}>
      {options.map((option) => (
        <label
          key={option.value}
          className="nd-line nd-chip"
          style={{ "--line": option.line ?? line } as CSSProperties}
        >
          <input
            type="radio"
            name={group}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.picture}
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
