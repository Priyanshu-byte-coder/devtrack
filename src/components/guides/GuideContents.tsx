"use client";

import { useEffect, useState } from "react";
import PixelSprite from "@/components/buddy/PixelSprite";
import type { GuideHeading } from "@/components/guides/headings";

/**
 * The guide's sections, with Bit next to the one being read. Always open
 * beside the text; behind a button above it on narrow screens.
 */
export default function GuideContents({
  headings,
}: {
  headings: GuideHeading[];
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(-1);

  useEffect(() => {
    const targets = headings.flatMap(
      ({ id }) => document.getElementById(id) ?? []
    );
    const find = () => {
      const line = innerHeight * 0.4;
      setCurrent(
        targets.filter((el) => el.getBoundingClientRect().top < line).length - 1
      );
    };
    find();
    addEventListener("scroll", find, { passive: true });
    return () => removeEventListener("scroll", find);
  }, [headings]);

  return (
    <nav aria-label="Contents" className="gd-contents">
      <button
        type="button"
        className="nd-btn nd-btn-alt"
        aria-expanded={open}
        aria-controls="guide-contents"
        onClick={() => setOpen(!open)}
      >
        Contents
      </button>
      <ol id="guide-contents" data-open={open}>
        {headings.map(({ id, text }, i) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={i === current ? "location" : undefined}
              onClick={() => setOpen(false)}
            >
              {i === current && <PixelSprite frame="runA" scale={2} />}
              {text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
