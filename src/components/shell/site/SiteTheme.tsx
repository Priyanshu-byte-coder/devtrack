"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Check, Palette } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  THEME_OPTIONS,
  type ThemeDefinition,
  type ThemeId,
} from "@/lib/themes";
import { useTheme } from "@/components/ThemeContext";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";
import s from "./site.module.css";

/** A theme's background with its two accents. */
function Swatch({ theme }: { theme: ThemeDefinition }) {
  const [bg, accent, second] = theme.swatch;
  return (
    <span aria-hidden="true" className={s.swatch} style={{ background: bg }}>
      <i style={{ background: accent }} />
      <i style={{ background: second }} />
    </span>
  );
}

function Menu({
  current,
  onSelect,
  onClose,
  place,
}: {
  current: ThemeId;
  onSelect: (theme: ThemeId) => void;
  onClose: () => void;
  place: "below" | "above";
}) {
  const t = useTranslations("themeMenu");
  const listRef = useRef<HTMLUListElement>(null);
  const menuRef = useKeepInViewport<HTMLDivElement>(true);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      ?.focus();
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    if (event.key === "Tab") {
      onClose();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]'
      ) ?? []
    );
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
            items.length;
    items[next]?.focus();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t("optionsAria")}
      className={s.themeMenu}
      data-place={place}
    >
      <p className={s.themeMenuTitle}>{t("selectTheme")}</p>
      <ul ref={listRef} onKeyDown={onKeyDown}>
        {THEME_OPTIONS.map((option) => {
          const active = option.id === current;
          return (
            <li key={option.id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => onSelect(option.id)}
                className={s.themeItem}
              >
                <Swatch theme={option} />
                <span>
                  <span className={s.themeName}>{option.name}</span>
                  <span className={s.themeDesc}>
                    {t(`descriptions.${option.id}`)}
                  </span>
                </span>
                {active && <Check aria-hidden="true" className={s.check} />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The theme switch for the public header and its phone menu: a button that
 * opens the list of themes. Same names and keys as ThemeToggle's compact
 * variant, in the night look.
 */
export default function SiteTheme({
  place = "below",
}: {
  place?: "below" | "above";
}) {
  const t = useTranslations("themeMenu");
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Only this menu closes, not the phone menu around it.
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const select = (next: ThemeId) => {
    setTheme(next);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={wrapRef} className={s.themeWrap}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`${s.btn} ${s.square}`}
        aria-label={t("chooseTheme")}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!theme}
      >
        <Palette aria-hidden="true" className={s.icon} />
      </button>
      {open && theme && (
        <Menu
          current={theme}
          onSelect={select}
          onClose={() => setOpen(false)}
          place={place}
        />
      )}
    </div>
  );
}
