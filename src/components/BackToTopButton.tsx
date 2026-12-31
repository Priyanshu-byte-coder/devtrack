"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import PixelIcon from "@/components/shell/PixelIcon";

const SHOW_AFTER_PX = 300;

/** How far down the page we are, 0 to 1. */
function readProgress() {
  const height = document.documentElement.scrollHeight - window.innerHeight;
  return height > 0 ? Math.min(window.scrollY / height, 1) : 0;
}

/** A block that fills up as you scroll down, and takes you back. */
export default function BackToTopButton() {
  const t = useTranslations("common");
  // The landing has its chapters for that (Reel).
  const isLanding = usePathname() === "/";
  const [isVisible, setIsVisible] = useState(false);
  const fill = useRef<HTMLSpanElement | null>(null);

  // Written straight to the element: every scroll event would be a render.
  const paint = useCallback(() => {
    fill.current?.style.setProperty("--progress", String(readProgress()));
  }, []);

  const mountFill = useCallback(
    (element: HTMLSpanElement | null) => {
      fill.current = element;
      paint();
    },
    [paint]
  );

  useEffect(() => {
    const onScroll = () => {
      setIsVisible(window.scrollY > SHOW_AFTER_PX);
      paint();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [paint]);

  if (!isVisible || isLanding) return null;

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <button
      type="button"
      onClick={scrollToTop}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        scrollToTop();
      }}
      aria-label={t("backToTop")}
      className="back-to-top"
    >
      <span>
        <PixelIcon name="up" />
      </span>
      {/* The same arrow in dark, showing only where the block is filled. */}
      <span ref={mountFill} className="back-to-top__fill">
        <PixelIcon name="up" />
      </span>
    </button>
  );
}
