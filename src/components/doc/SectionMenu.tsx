"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The sections of a long page, with the one being read lit up. A column next
 * to the text on wide screens, a strip under the header on phones.
 */
export default function SectionMenu({
  items,
}: {
  items: Array<{ id: string; title: string }>;
}) {
  const [current, setCurrent] = useState(items[0]?.id);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = innerHeight * 0.35;
      const passed = items.filter(({ id }) => {
        const section = document.getElementById(id);
        return section && section.getBoundingClientRect().top <= line;
      });
      const atEnd =
        scrollY > 0 &&
        scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
      setCurrent((atEnd ? items : passed).at(-1)?.id ?? items[0]?.id);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [items]);

  // Keeps the lit one in view on the strip, without moving the page.
  useEffect(() => {
    const strip = list.current;
    const link = strip?.querySelector<HTMLElement>("[aria-current]");
    if (!strip || !link || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollTo({ left: link.offsetLeft - 18, behavior: "smooth" });
  }, [current]);

  return (
    <nav aria-label="On this page" className="doc-menu">
      <ul ref={list}>
        {items.map(({ id, title }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
