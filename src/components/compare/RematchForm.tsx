"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { duelPath } from "@/lib/duel";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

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
  const router = useRouter();
  const id = useId();
  const [left, setLeft] = useState(defaultLeft);
  const [right, setRight] = useState(defaultRight);
  const [error, setError] = useState<string | null>(null);

  const swap = () => {
    setLeft(right);
    setRight(left);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const a = parseGitHubLookup(left);
    const b = parseGitHubLookup(right);
    if (!a || !b) {
      setError("Enter a GitHub username or profile link for each player.");
      return;
    }
    if (a.toLowerCase() === b.toLowerCase()) {
      setError("Pick two different developers.");
      return;
    }
    setError(null);
    router.push(duelPath(a, b));
  };

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    color: string
  ) => (
    <label className="min-w-0 flex-1">
      <span
        className="font-pixel text-[10px] uppercase tracking-[0.14em]"
        style={{ color }}
      >
        {label}
      </span>
      <span className="px-frame mt-2 flex items-center bg-[var(--card)]">
        <span
          aria-hidden="true"
          className="pl-3 font-pixel text-sm"
          style={{ color }}
        >
          @
        </span>
        <input
          value={value}
          onChange={(e) => set(e.target.value)}
          placeholder="github-username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
          className="w-0 min-w-0 flex-1 bg-transparent px-2 py-3 font-mono text-sm text-[var(--card-foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
        />
      </span>
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Start a duel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {field("Player 1", left, setLeft, "var(--accent)")}
        <span className="flex flex-col items-center gap-1 self-center sm:pb-1">
          <span
            aria-hidden="true"
            className="font-pixel text-lg text-[var(--muted-foreground)]"
          >
            VS
          </span>
          <button
            type="button"
            onClick={swap}
            disabled={left.trim() === "" && right.trim() === ""}
            aria-label="Swap players"
            title="Swap players"
            className="px-btn px-btn-sm px-btn-ghost disabled:pointer-events-none disabled:opacity-50"
          >
            <ArrowLeftRight
              aria-hidden="true"
              className="h-4 w-4 rotate-90 sm:rotate-0"
            />
          </button>
        </span>
        {field("Player 2", right, setRight, "#fb7185")}
        <button type="submit" className="px-btn shrink-0">
          {submitLabel}
        </button>
      </div>
      <p
        id={`${id}-hint`}
        role={error ? "alert" : undefined}
        className={`mt-2 text-xs ${error ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]"}`}
      >
        {error ?? "Enter GitHub usernames or profile links. No sign-up needed."}
      </p>
    </form>
  );
}
