import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getHost, returnBit, takeBit } from "@/components/buddy/flight";
import { HALF_H, type CreateProp } from "@/components/nd/stage/mountProp";
import { createKeyboard } from "@/components/top/stage/keyboard";
import { createMonument } from "@/components/top/stage/monument";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";

const SCREENS = [
  { width: 1440, height: 822 },
  { width: 1024, height: 690 },
  { width: 390, height: 287 },
];
const hub = { languages: [...TOP_LANGUAGES], countries: [...TOP_COUNTRIES] };

let end = () => {};
/** The real scene without a graphics card, one frame at a time. */
function stage<D>(
  create: CreateProp<D>,
  data: D,
  { width, height } = SCREENS[0]
) {
  const box = document.createElement("div");
  const canvas = document.createElement("canvas");
  box.append(canvas);
  Object.defineProperties(canvas, {
    clientWidth: { value: width },
    clientHeight: { value: height },
    getBoundingClientRect: { value: () => new DOMRect(0, 0, width, height) },
  });
  let seed = 7;
  const prop = create(
    {
      canvas,
      random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      reduced: false,
      light: false,
      onClick() {},
    },
    data
  );
  end = () => prop.dispose?.();
  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 160);
  const wide = width >= 900;
  const halfW = HALF_H * camera.aspect;
  prop.layout({
    x: wide ? halfW * 0.48 : 0,
    y: 0.05,
    width: halfW * (wide ? 0.94 : 1.8),
    height: HALF_H * (wide ? 1.62 : 1.7),
    wide,
    halfW,
  });
  let age = 0;
  return {
    prop,
    box,
    run(seconds: number) {
      for (let i = 0; i < seconds * 60; i++) {
        vi.advanceTimersByTime(1000 / 60);
        age += 1 / 60;
        const frame = {
          t: performance.now() / 1000,
          dt: 1 / 60,
          age,
          pointer: { x: 0, y: 0 },
          scroll: 0,
        };
        prop.update(frame);
        prop.aim!(camera, frame);
      }
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  returnBit("scene");
  end();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the board", () => {
  it("has him back at once, however early he was taken", () => {
    const { prop, run } = stage(createKeyboard, hub);
    const [, bit] = prop.object.children;
    // Nothing to see yet, so nowhere to start from.
    expect(getHost()!.sight()).toBeNull();
    run(0.5);
    takeBit();
    run(0.5);
    expect(bit.visible).toBe(false);

    // On his own feet: he doesn't drop in from above any more.
    returnBit("scene");
    run(0.1);
    expect(bit.visible).toBe(true);
    const { x, y, height } = getHost()!.sight()!;
    expect(height).toBeGreaterThan(50);
    expect(x).toBeGreaterThan(720);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(822);

    end();
    end = () => {};
    expect(getHost()).toBeNull();
  });

  it("says what he stands on only while he's there", () => {
    const { box, run } = stage(createKeyboard, hub);
    const names = () =>
      [...box.querySelectorAll<HTMLElement>(".tp-label")].filter(
        (label) => !label.hidden
      ).length;
    run(2.5);
    expect(names()).toBe(1);
    takeBit();
    run(0.1);
    expect(names()).toBe(0);
    returnBit("scene");
    run(0.1);
    expect(names()).toBe(1);
  });

  it.each(SCREENS)("knows every list's key on $width x $height", (screen) => {
    const { run } = stage(createKeyboard, hub, screen);
    run(0.1);
    const { key } = getHost()!;
    for (const href of [
      ...TOP_LANGUAGES.map(({ slug }) => `/top/${slug}`),
      ...TOP_COUNTRIES.map(({ slug }) => `/top/country/${slug}`),
    ]) {
      const { x, y, tile } = key!(href)!;
      const { right, up } = tile;
      // Where on the key he stands, from its middle: right and up.
      const area = right.x * up.y - right.y * up.x;
      const dx = x - tile.x;
      const dy = y - tile.y;
      const across = (dx * up.y - dy * up.x) / area;
      const along = (right.x * dy - right.y * dx) / area;
      expect(Math.abs(across)).toBeLessThan(0.05);
      // In front of its picture's middle, but still on it.
      expect(along).toBeLessThan(0);
      expect(along).toBeGreaterThan(-0.5);
      expect(right.x).toBeGreaterThan(0);
      expect(up.y).toBeLessThan(0);
    }
    expect(key!("/top/cobol")).toBeNull();
  });
});

describe("a list's hill", () => {
  const lists = [
    { kind: "language", slug: "rust", players: [] },
    { kind: "country", slug: "japan", players: [] },
  ] as const;

  it.each(lists.flatMap((list) => SCREENS.map((screen) => ({ list, screen }))))(
    "is ready for him: $list.slug, $screen.width x $screen.height",
    ({ list, screen }) => {
      takeBit();
      const { run } = stage(createMonument, { ...list, players: [] }, screen);
      run(0.3);
      const { sight, expect: await_ } = getHost()!;
      await_!(0.9);
      run(0.9);
      const there = sight()!;
      expect(there.x).toBeGreaterThan(0);
      expect(there.x).toBeLessThan(screen.width);
      expect(there.y).toBeGreaterThan(screen.height * 0.4);
      expect(there.y).toBeLessThan(screen.height * 1.05);
      expect(there.height).toBeGreaterThan(30);

      // And he carries on from there, as big as he came.
      returnBit("scene");
      run(1 / 60);
      const next = sight()!;
      expect(next.height / there.height).toBeCloseTo(1, 1);
      expect(Math.hypot(next.x - there.x, next.y - there.y)).toBeLessThan(6);
    }
  );
});
