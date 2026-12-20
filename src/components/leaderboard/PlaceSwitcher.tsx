"use client";

import { useRouter } from "next/navigation";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** Jumps to another board of the same kind: another state, city or college. */
export default function PlaceSwitcher({
  label,
  value,
  options,
}: {
  label: string;
  /** The open board's link. */
  value: string;
  options: Array<{ href: string; label: string }>;
}) {
  const router = useRouter();
  return (
    <>
      <label className="sr-only" htmlFor="leaderboard-place-switch">
        {label}
      </label>
      <select
        id="leaderboard-place-switch"
        value={value}
        onChange={(event) => router.push(event.target.value, { scroll: false })}
        className={cn(
          nativeSelectClass,
          "px-frame h-9 max-w-[16rem] px-2.5 font-mono text-sm hover:bg-[var(--control-hover)]"
        )}
      >
        {options.map((option) => (
          <option key={option.href} value={option.href}>
            {option.label}
          </option>
        ))}
      </select>
    </>
  );
}
