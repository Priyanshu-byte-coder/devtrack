import { beforeEach, describe, expect, it, vi } from "vitest";

const toPng = vi.hoisted(() => vi.fn());
vi.mock("html-to-image", () => ({ toPng }));

import { streakCardPng } from "@/lib/gamification/streak-image";

const NUMBERS = { current: 128, longest: 204, activeDays: 311 };

describe("streak picture", () => {
  beforeEach(() => {
    toPng.mockReset();
    HTMLImageElement.prototype.decode = vi.fn(async () => {});
  });

  it("is a full card with the streak, drawn off screen", async () => {
    let text = "";
    toPng.mockImplementation(async (card: HTMLElement) => {
      text = card.textContent ?? "";
      expect(HTMLImageElement.prototype.decode).toHaveBeenCalled();
      return "data:image/png;base64,x";
    });
    await expect(streakCardPng(NUMBERS)).resolves.toMatch(/^data:image/);
    expect(text).toBe(
      "128DAY STREAK204LONGEST311ACTIVE DAYSWHAT'S YOUR STREAK?DEVTRACK.LIVE"
    );
    expect(toPng.mock.calls[0][1]).toMatchObject({ width: 1200, height: 630 });
    expect(document.body.children).toHaveLength(0);
  });

  it("cleans up when it fails", async () => {
    toPng.mockRejectedValue(new Error("tainted"));
    await expect(streakCardPng(NUMBERS)).rejects.toThrow("tainted");
    expect(document.body.children).toHaveLength(0);
  });
});
