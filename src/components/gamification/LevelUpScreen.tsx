"use client";

import { useEffect, useRef, useState, type FocusEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { m, useReducedMotion } from "motion/react";
import BitFigure from "@/components/buddy/BitFigure";
import Link from "@/components/Link";
import PixelIcon from "@/components/shell/PixelIcon";
import type { Tier } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { duration, ease } from "@/lib/motion";
import BlockWord from "./BlockWord";
import type { Celebration } from "./LevelUpCelebration";

const DISMISS_MS = 10_000;
const CONFETTI = [
  "#ffbe2e",
  "#2fe0cd",
  "#7a9dff",
  "#c582ff",
  "#ff4f6d",
  "#2fdc6c",
];

/** Blocks that burst out from the middle and fall, further on bigger screens. */
function Confetti() {
  return Array.from({ length: 36 }, (_, i) => {
    const angle = (i / 36) * Math.PI * 2;
    const distance = 34 + (i % 4) * 14;
    const size = 12 + (i % 3) * 8;
    return (
      <m.i
        key={i}
        aria-hidden="true"
        className="level-up__confetti"
        style={{
          width: size,
          height: size,
          background: CONFETTI[i % CONFETTI.length],
        }}
        initial={{ x: "0vmin", y: "0vmin", opacity: 1 }}
        animate={{
          x: `${Math.cos(angle) * distance}vmin`,
          y: `${Math.sin(angle) * distance + 18}vmin`,
          opacity: 0,
          rotate: 90 * (i % 3),
        }}
        transition={{ duration: 1.6, ease: "easeOut", delay: 0.35 }}
      />
    );
  });
}

/**
 * The reward: the new tier or level in huge lit blocks with Bit cheering on
 * top, over everything but the phone tab bar. It goes away by itself, on
 * Escape, on a click beside the buttons, and when the focus moves on.
 */
export default function LevelUpScreen({
  celebration,
  login,
  tier,
  onClose,
}: {
  celebration: Celebration;
  login: string;
  tier: Tier;
  onClose: () => void;
}) {
  const t = useTranslations("celebration");
  const still = useReducedMotion();
  const screen = useRef<HTMLDivElement>(null);
  /** It waits while the pointer or the focus is on a button. */
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const isTier = celebration.kind === "tier";
  const profile = `/u/${login.toLowerCase()}`;

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(onClose, DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [held, onClose]);

  useEffect(() => {
    const before = document.activeElement;
    const own = screen.current;
    own?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const focused = document.activeElement;
      const lost = focused === document.body || own?.contains(focused);
      if (lost && before instanceof HTMLElement)
        before.focus({ preventScroll: true });
    };
  }, [onClose]);

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next && !event.currentTarget.contains(next)) onClose();
  };

  // On <body>: the card this belongs to recolours everything inside it.
  return createPortal(
    <m.div
      ref={screen}
      role="dialog"
      aria-label={
        isTier
          ? t("reachedTier", { tier: TIER_STYLE[celebration.to].label })
          : t("reachedLevel", { level: celebration.to })
      }
      tabIndex={-1}
      data-tier={isTier ? celebration.to : tier}
      className="level-up"
      onClick={onClose}
      onBlur={onBlur}
      initial={still ? { opacity: 0 } : { opacity: 0, y: -40 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: still ? 0.15 : duration.base, ease: ease.out }}
    >
      {!still && <Confetti />}

      <div className="level-up__word">
        <BitFigure cheer />
        <BlockWord
          text={
            isTier
              ? TIER_STYLE[celebration.to].label.toUpperCase()
              : `LV ${celebration.to}`
          }
        />
      </div>

      <m.div
        className="level-up__band"
        initial={still ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: duration.slow, ease: ease.out }}
      >
        <p>{isTier ? t("tierUp") : t("levelUp")}</p>
        {!isTier && (
          <p>
            {t("levelChange", { from: celebration.from, to: celebration.to })}
          </p>
        )}
      </m.div>

      <div
        className="level-up__actions"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) =>
          setFocused(event.currentTarget.contains(event.relatedTarget))
        }
      >
        <Link href={`${profile}#share`} className="nd-btn">
          {t("shareCard")}
        </Link>
        <Link href={`${profile}#readme-badges`} className="nd-btn nd-btn-alt">
          {t("addToReadme")}
        </Link>
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label={t("close")}
        className="level-up__close nd-line"
      >
        <PixelIcon name="cross" size={18} />
      </button>
    </m.div>,
    document.body
  );
}
