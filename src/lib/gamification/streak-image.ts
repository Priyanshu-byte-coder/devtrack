import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { toPng } from "html-to-image";
import { SHARE_CARD_SIZE } from "./share-card";
import { StreakCard, type StreakNumbers } from "./streak-card";
import "@/components/profile/studio.css";

/**
 * The streak card as a PNG data URL. Drawn in the browser, because the
 * dashboard's numbers are private: nothing may put them at an address.
 */
export async function streakCardPng(numbers: StreakNumbers): Promise<string> {
  const host = document.createElement("div");
  host.className = "cs-frame";
  // Laid out but out of sight; the picture is taken of its child.
  host.style.cssText = `position:fixed;left:-9999px;top:0;width:${SHARE_CARD_SIZE.width}px;height:${SHARE_CARD_SIZE.height}px`;
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(StreakCard, numbers)));
    await Promise.all([
      document.fonts?.ready,
      ...[...host.querySelectorAll("img")].map((img) => {
        img.loading = "eager";
        return img.decode();
      }),
    ]);
    return await toPng(host.firstElementChild as HTMLElement, {
      ...SHARE_CARD_SIZE,
      pixelRatio: 1,
    });
  } finally {
    root.unmount();
    host.remove();
  }
}
