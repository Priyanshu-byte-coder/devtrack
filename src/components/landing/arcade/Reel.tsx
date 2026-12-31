"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { CHAPTERS, STORY_END } from "./film/script";

/** Where each chapter is on the page, in pixels. */
function positions(): number[] {
  const story = document.getElementById("story");
  const finale = document.getElementById("play");
  if (!story || !finale) return [];
  const top = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY;
  const run = story.offsetHeight - innerHeight;
  return CHAPTERS.map(({ at }, i) =>
    i === CHAPTERS.length - 1
      ? top(finale) + finale.offsetHeight - innerHeight
      : top(story) + (at / STORY_END) * run
  );
}

/**
 * The landing's chapters, in the header: one pixel each. The one you're in
 * has its eyes open; click another to go there.
 */
export default function Reel() {
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const update = () => {
      const seen = scrollY + innerHeight * 0.35;
      const passed = positions().filter((y) => y <= seen).length;
      setCurrent(Math.max(0, passed - 1));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <ol className="nd-reel" aria-label="Chapters">
      {CHAPTERS.map(({ name, color }, i) => (
        <li key={name} style={{ ["--c" as string]: color }}>
          <button
            type="button"
            aria-label={name}
            aria-current={i === current ? "step" : undefined}
            className={cn(i < current && "is-past")}
            onClick={() =>
              window.scrollTo({ top: positions()[i], behavior: "instant" })
            }
          >
            <i aria-hidden="true" />
            <span aria-hidden="true">{name}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
