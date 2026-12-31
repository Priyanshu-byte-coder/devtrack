import { describe, expect, it } from "vitest";
import { ROUNDS } from "@/lib/duel";
import {
  BOUTS,
  CHAPTERS,
  DAYS,
  DUEL_END,
  DUEL_START,
  FINALE_END,
  FINALE_START,
  FINAL_SCORE,
  FOLD,
  LANDED,
  MISSED,
  STILLS,
  STORY_END,
  SUBTITLES,
  boutAt,
  posesAt,
  shareAt,
  streakAt,
} from "@/components/landing/arcade/film/script";
import {
  WORD_COLUMNS,
  WORD_PIXELS,
} from "@/components/landing/arcade/film/word";

describe("the landing page's film", () => {
  it("duels over DevTrack's own rounds, in order", () => {
    expect(BOUTS.map((bout) => bout.key)).toEqual(ROUNDS.map(({ key }) => key));
    expect(FINAL_SCORE).toEqual([5, 3]);
    expect(SUBTITLES.map(([, , line]) => line).join(" ")).toContain("5 to 3");
  });

  it("moves the line towards whoever loses the round", () => {
    let before = shareAt(DUEL_START);
    expect(before).toBeCloseTo(0.5);
    for (let i = 0; i < BOUTS.length; i++) {
      // The last moment of round i.
      const end =
        i === BOUTS.length - 1 ? DUEL_END : DUEL_START + (i + 1) * 0.62;
      const after = shareAt(end - 0.001);
      expect(boutAt(end - 0.001).i).toBe(i);
      if (BOUTS[i].winner === 0) expect(after).toBeGreaterThan(before);
      else expect(after).toBeLessThan(before);
      before = after;
    }
  });

  it("never squeezes either side out of the picture", () => {
    for (let t = DUEL_START; t <= DUEL_END; t += 0.01) {
      expect(shareAt(t)).toBeGreaterThan(0.3);
      expect(shareAt(t)).toBeLessThan(0.7);
    }
  });

  it("loses the streak on the missed day and starts again from one", () => {
    expect(streakAt(3.3)).toBe(MISSED);
    expect(streakAt(3.6)).toBe(0);
    expect(streakAt(LANDED.get(MISSED + 1)! + 0.001)).toBe(1);
    expect(LANDED.has(MISSED)).toBe(false);
  });

  it("folds the whole year up, one day per place", () => {
    expect(FOLD).toHaveLength(DAYS);
    expect(new Set(FOLD.map(String)).size).toBe(DAYS);
  });

  it("has each of them look at the other during a round", () => {
    const middle = DUEL_START + 0.2;
    expect(posesAt(middle, false).map(([, x]) => x)).toEqual([1, -1]);
    // On a phone the friend is above.
    expect(posesAt(middle, true).map(([, , y]) => y)).toEqual([-1, 1]);
  });

  it("keeps subtitles, stills and chapters in order and inside the film", () => {
    for (const [i, [from, to]] of SUBTITLES.entries()) {
      expect(from).toBeLessThan(to);
      if (i) expect(from).toBeGreaterThanOrEqual(SUBTITLES[i - 1][1]);
    }
    expect(STILLS).toEqual([...STILLS].sort((a, b) => a - b));
    expect(STORY_END).toBeLessThan(FINALE_START);
    const inStory = CHAPTERS.slice(0, -1);
    expect(inStory.every(({ at }) => at <= STORY_END)).toBe(true);
    expect(CHAPTERS.at(-1)?.at).toBe(FINALE_END);
  });

  it("spells the word without gaps or overlaps", () => {
    const places = new Set(WORD_PIXELS.map(({ x, y }) => `${x},${y}`));
    expect(places.size).toBe(WORD_PIXELS.length);
    expect(Math.max(...WORD_PIXELS.map(({ x }) => x))).toBe(WORD_COLUMNS - 1);
  });
});
