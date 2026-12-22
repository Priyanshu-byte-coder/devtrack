"use client";

import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { barCaptionClass, barControlClass } from "@/components/leaderboard/bar";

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
    <div
      className={cn(
        barControlClass,
        "relative max-w-full focus-within:ring-2 focus-within:ring-[var(--focus-ring)] sm:max-w-[calc(100%-8px)]"
      )}
    >
      <span aria-hidden="true" className={barCaptionClass}>
        {caption}
      </span>
      <span aria-hidden="true" className="min-w-0 flex-1 break-words">
        {current}
      </span>
      <ChevronDown
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]"
      />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => router.push(event.target.value, { scroll: false })}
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
