"use client";

import { useId, type CSSProperties } from "react";
import { m, useReducedMotion } from "motion/react";
import { blockAdvance, blockTextPath } from "@/lib/gamification/block-font";
import { spring } from "@/lib/motion";

/** How far the letters stick out, in blocks. */
const DEPTH = 2;
const HEIGHT = 10 + DEPTH;

/** The letter's solid body: the same shape again and again, down to the right. */
function sidePath(letter: string, x: number) {
  let path = "";
  for (let step = DEPTH; step > 0; step -= 0.5)
    path += blockTextPath(letter, x + step, step, 1);
  return path;
}

/**
 * A word in the heading font, every pixel of it a lit block. The letters drop
 * in one after the other. Colours come from --tier; the word is a picture, so
 * say it in text too.
 */
export default function BlockWord({ text }: { text: string }) {
  const block = useId();
  const still = useReducedMotion();
  const letters = [...text].map((letter, i, all) => ({
    letter,
    x: all.slice(0, i).reduce((sum, before) => sum + blockAdvance(before), 0),
  }));
  const last = letters[letters.length - 1];
  const width = last.x + blockAdvance(last.letter) - 1 + DEPTH;

  return (
    <svg
      viewBox={`0 0 ${width} ${HEIGHT}`}
      className="block-word"
      style={{ "--ratio": width / HEIGHT } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern
          id={block}
          width="1"
          height="1"
          patternUnits="userSpaceOnUse"
          className="block-word__block"
        >
          <rect width="1" height="1" />
          <rect x=".05" y=".05" width=".9" height=".9" />
          <rect x=".05" y=".05" width=".9" height=".18" />
        </pattern>
      </defs>
      {letters.map(({ letter, x }, i) =>
        letter === " " ? null : (
          <m.g
            key={i}
            initial={still ? false : { y: -HEIGHT, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ ...spring.bouncy, delay: 0.2 + i * 0.07 }}
          >
            <path d={sidePath(letter, x)} className="block-word__side" />
            <path d={blockTextPath(letter, x, 0, 1)} fill={`url(#${block})`} />
          </m.g>
        )
      )}
    </svg>
  );
}
