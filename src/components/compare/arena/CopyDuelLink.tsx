"use client";

import { useState } from "react";
import css from "./duel.module.css";

/** Copies the duel's address, and says whether it worked. */
export default function CopyDuelLink({ url }: { url: string }) {
  const [said, say] = useState("Copy link");
  return (
    <button
      type="button"
      className={css.button}
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          say("Copied");
        } catch {
          say("Couldn't copy");
        }
        window.setTimeout(() => say("Copy link"), 2000);
      }}
    >
      {said}
    </button>
  );
}
