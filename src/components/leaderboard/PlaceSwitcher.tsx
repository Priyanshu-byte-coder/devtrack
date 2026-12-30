"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { markOpening, withPending } from "@/components/leaderboard/BoardBusy";
import css from "@/components/leaderboard/board.module.css";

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
  /** What was picked, until its board is there. */
  const [picked, setPicked] = useState({ href: value, from: value });
  // Once it is there it is over: going back must not bring the choice back.
  if (picked.from !== value) setPicked({ href: value, from: value });
  const open = picked.from === value ? picked.href : value;
  const current = options.find((option) => option.href === open)?.label;
  return (
    // A select cannot wrap its text, so a long college name would be cut
    // off. The open place shows as wrapping text instead, with the native
    // select laid invisibly over it: tapping anywhere still opens the
    // phone's own picker.
    <div className={css.control}>
      <span aria-hidden="true">{caption}</span>
      <span aria-hidden="true" className="min-w-0 break-words">
        {current}
      </span>
      <ChevronDown
        aria-hidden="true"
        width={15}
        height={15}
        className="shrink-0"
      />
      <select
        aria-label={label}
        value={open}
        onChange={(event) => {
          const href = event.target.value;
          setPicked({ href, from: value });
          const to = withPending(href);
          markOpening(to);
          router.push(to, { scroll: false });
        }}
        // Themed like every select, so the open list of options matches;
        // the select itself is invisible and the ring shows on the wrapper.
        className={cn(
          nativeSelectClass,
          "absolute inset-0 h-full w-full cursor-pointer appearance-none text-sm opacity-0 focus-visible:ring-0"
        )}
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
