"use client";

import { useRouter } from "next/navigation";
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
  return (
    <div
      className={cn(barControlClass, "max-w-full sm:max-w-[calc(100%-8px)]")}
    >
      <span aria-hidden="true" className={barCaptionClass}>
        {caption}
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => router.push(event.target.value, { scroll: false })}
        className={cn(
          nativeSelectClass,
          // A select cannot wrap its text, so it may use the whole row.
          "min-w-0 flex-1 border-0 bg-transparent py-0 pl-0 pr-6 text-sm"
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
