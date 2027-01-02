"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { duelPath } from "@/lib/duel";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

/** State and checks for a "start a duel" form with two GitHub names. */
export function useDuelForm(defaultLeft = "", defaultRight = "") {
  const router = useRouter();
  const [left, setLeft] = useState(defaultLeft);
  const [right, setRight] = useState(defaultRight);
  const [error, setError] = useState<string | null>(null);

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

  return { left, setLeft, right, setRight, error, submit };
}
