"use client";

import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

/** Jumps to another board of the same kind: another state, city or college. */
export default function PlaceSwitcher({
  label,
  value,
  options,
}: {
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
    <div className="nd-line lb-switch">
      <span aria-hidden="true">{current}</span>
      <ChevronDown aria-hidden="true" size={22} />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => router.push(event.target.value, { scroll: false })}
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
