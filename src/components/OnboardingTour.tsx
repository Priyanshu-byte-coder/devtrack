"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { driver, type DriveStep, type PopoverDOM } from "driver.js";
import "driver.js/dist/driver.css";
import BitFigure from "@/components/buddy/BitFigure";

/** Set as soon as the tour starts, so it never shows twice in one browser. */
export const TOUR_SEEN_KEY = "devtrack:onboarding-seen";

type StepKey =
  "welcome" | "stats" | "rank" | "activity" | "focus" | "nav" | "gameOn";

interface TourStepDefinition {
  element?: string;
  key: StepKey;
}

const TOUR_STEP_DEFINITIONS: TourStepDefinition[] = [
  { key: "welcome" },
  { element: '[data-tour="stats"]', key: "stats" },
  { element: '[data-tour="rank"]', key: "rank" },
  { element: '[data-tour="activity"]', key: "activity" },
  { element: '[data-tour="focus"]', key: "focus" },
  { element: '[data-tour="nav"]', key: "nav" },
  { key: "gameOn" },
];

function isVisible(selector: string) {
  const el = document.querySelector(selector);
  if (!(el instanceof HTMLElement)) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function markSeen() {
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, "1");
  } catch {
    // Storage blocked: the server flag below still covers it.
  }
  fetch("/api/user/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seen_onboarding: true }),
  }).catch(() => {});
}

function alreadySeen() {
  try {
    return window.localStorage.getItem(TOUR_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** A block per step instead of "2 / 7", which screen readers still get. */
function drawProgress(progress: HTMLElement, current: number, total: number) {
  progress.setAttribute("role", "img");
  progress.setAttribute("aria-label", progress.textContent ?? "");
  progress.replaceChildren(
    ...Array.from({ length: total }, (_, i) => {
      const block = document.createElement("i");
      if (i < current) block.dataset.on = "";
      return block;
    })
  );
}

/** Makes a place for Bit on top of the step's plate. */
function addBitSpot(popover: PopoverDOM) {
  const spot = document.createElement("div");
  spot.className = "tour-bit";
  popover.wrapper.prepend(spot);
  return spot;
}

/**
 * The first-run tour of the overview page. Shown once per account: it is
 * marked seen the moment it starts (server flag plus a local mark), so
 * leaving halfway or opening another tab never brings it back.
 */
export default function OnboardingTour() {
  const pathname = usePathname();
  const t = useTranslations("navigation.onboarding");
  /** Where Bit stands. He opens and closes the tour. */
  const [bitSpot, setBitSpot] = useState<HTMLElement | null>(null);

  const steps = useMemo<DriveStep[]>(() => {
    return TOUR_STEP_DEFINITIONS.map((def) => {
      const step: DriveStep = {
        popover: {
          title: t(`steps.${def.key}.title`),
          description: t(`steps.${def.key}.description`),
        },
      };
      if (def.element) {
        step.element = def.element;
      }
      return step;
    });
  }, [t]);

  useEffect(() => {
    if (pathname !== "/dashboard") return;
    if (window.navigator.webdriver || alreadySeen()) return;

    // Let the widgets render first, so the steps have something to point at.
    const timer = window.setTimeout(() => {
      if (alreadySeen()) return;
      const visibleSteps = steps.filter(
        (step) => typeof step.element !== "string" || isVisible(step.element)
      );
      markSeen();
      const tour = driver({
        steps: visibleSteps,
        showProgress: true,
        progressText: "{{current}} / {{total}}",
        nextBtnText: t("nextBtnText"),
        prevBtnText: t("prevBtnText"),
        doneBtnText: t("doneBtnText"),
        popoverClass: "devtrack-tour",
        overlayColor: "#020204",
        // Dark enough to put out the page's own Bit, behind the one on the plate.
        overlayOpacity: 0.9,
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        stagePadding: 6,
        stageRadius: 0,
        allowClose: true,
        onPopoverRender: (popover, { state }) => {
          const index = state.activeIndex ?? 0;
          const last = visibleSteps.length - 1;
          drawProgress(popover.progress, index + 1, visibleSteps.length);
          setBitSpot(
            index === 0 || index === last ? addBitSpot(popover) : null
          );
        },
        onDestroyed: () => setBitSpot(null),
      });
      tour.drive();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [pathname, steps, t]);

  return bitSpot && createPortal(<BitFigure cheer />, bitSpot);
}
