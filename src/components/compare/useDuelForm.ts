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
  const [submitted, setSubmitted] = useState(false);

  const a = parseGitHubLookup(left);
  const b = parseGitHubLookup(right);

  let error: string | null = null;

  if (submitted) {
    if (!a || !b) {
      error = "Enter a GitHub username or profile link for each player.";
    } else if (a.toLowerCase() === b.toLowerCase()) {
      error = "Pick two different developers.";
    }
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!a || !b || a.toLowerCase() === b.toLowerCase()) {
      setSubmitted(true);
      return;
    }

    setSubmitted(false);
    router.push(duelPath(a, b));
  };

  return { left, setLeft, right, setRight, error, submit };
}
