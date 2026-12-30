"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The sections of a long page, with the one being read lit up. A column next
 * to the text on wide screens, a strip under the header on phones.
 */
export default function SectionMenu({
  items,
  onJump,
}: {
  items: Array<{ id: string; title: string; href?: string }>;
  /** Goes to a section that isn't in the page yet. */
  onJump?: (href: string) => void;
}) {
  const [current, setCurrent] = useState(items[0]?.id);
  const ids = items.map((item) => item.id).join(" ");
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const all = ids.split(" ");
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = innerHeight * 0.35;
      const passed = all.filter((id) => {
        const section = document.getElementById(id);
        return section && section.getBoundingClientRect().top <= line;
      });
      const atEnd =
        scrollY > 0 &&
        scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
      // Nothing passed: at the top, or deep inside a section that has left
      // the page.
      setCurrent(
        (last) =>
          (atEnd ? all : passed).at(-1) ?? (scrollY < 400 ? all[0] : last)
      );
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
  }, [ids]);

  // Keeps the lit one in view in the menu, without moving the page.
  useEffect(() => {
    const menu = list.current;
    const link = menu?.querySelector<HTMLElement>("[aria-current]");
    if (!menu || !link) return;
    menu.scrollTo({
      left: link.offsetLeft - 18,
      top: link.offsetTop - menu.clientHeight / 2,
      behavior: "smooth",
    });
  }, [current]);

  return (
    <nav aria-label="On this page" className="doc-menu">
      <ul ref={list}>
        {items.map(({ id, title, href = `#${id}` }) => (
          <li key={id}>
            <a
              href={href}
              onClick={() => onJump?.(href)}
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
