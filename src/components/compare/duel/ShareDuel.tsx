"use client";

import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import css from "./duel.module.css";

/** Sends the result to somebody. */
export default function ShareDuel({
  url,
  text,
}: {
  url: string;
  /** What the post says. */
  text: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();
  const post = new URLSearchParams({
    text,
    url: `${url}?utm_source=x&utm_medium=social&utm_campaign=duel`,
  });
  return (
    <div className={css.share}>
      <a
        href={`https://x.com/intent/tweet?${post}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Post on X
      </a>
      <button type="button" onClick={() => copy(url)}>
        {isCopied() ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
