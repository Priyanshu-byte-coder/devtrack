"use client";

import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import css from "./board.module.css";

/** Jumps to another board of the same kind: another state, city or college. */
export default function PlaceSwitcher({
  caption,
  label,
  value,
  options,
}: {
  /** Shown in the bar before the place: "State". */
  caption: string;
  /** The select's accessible name: "Switch state". */
  label: string;
  /** The open board's link. */
  value: string;
  options: Array<{ href: string; label: string }>;
}) {
  const router = useRouter();
  const current = options.find((option) => option.href === value)?.label;
  return (
    // A select cannot wrap its text, so a long college name would be cut
    // off. The open place shows as wrapping text instead, with the native
    // select laid invisibly over it: tapping anywhere still opens the
    // phone's own picker.
    <div className={css.control}>
      <span aria-hidden="true" className={css.caption}>
        {caption}
      </span>
      <span aria-hidden="true" className={css.current}>
        {current}
      </span>
      <ChevronDown aria-hidden="true" size={16} className={css.chevron} />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => router.push(event.target.value, { scroll: false })}
        className={css.cover}
      >
        {options.map((option) => (
          <option key={option.href} value={option.href}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
