"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type Section =
  | "profile"
  | "language"
  | "leaderboard"
  | "spotlight"
  | "digest"
  | "notifications"
  | "accounts"
  | "organizations"
  | "discord"
  | "privacy"
  | "webhooks";

export interface SettingsNavItem {
  id: `settings-${Section}`;
  name: Section;
}

/**
 * The list of settings sections, with the one on screen lit. A column on wide
 * screens; a row that scrolls sideways on the rest.
 */
export default function SettingsNav({ items }: { items: SettingsNavItem[] }) {
  const t = useTranslations("hq.settings.nav");
  const [active, setActive] = useState(items[0]?.id);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        // The topmost section still on screen is the one being read.
        const first = items.find((item) => visible.has(item.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-150px 0px -55% 0px" }
    );
    for (const item of items) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  useEffect(() => {
    const row = list.current;
    const lit = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && lit) {
      row.scrollLeft = lit.offsetLeft - (row.clientWidth - lit.offsetWidth) / 2;
    }
  }, [active]);

  return (
    <nav aria-label={t("aria")} className="set-nav nd-bleed">
      <ul ref={list}>
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              aria-current={item.id === active ? "location" : undefined}
              onClick={() => setActive(item.id)}
            >
              {t(item.name)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
