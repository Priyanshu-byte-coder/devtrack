import { Vector3, type Camera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bitIsOut,
  bringBuddyHome,
  getTrip,
  hostBit,
  sendBuddyAway,
  setBuddyPresent,
  type Host,
  type Sight,
} from "@/components/buddy/flight";
import { createGuide, type Guide } from "@/components/top/stage/guide";

/** What he was last drawn with, and on. */
const drawn = vi.hoisted(() => ({ camera: null as unknown, ground: 1 }));
// Everything but the graphics card is real.
vi.mock("three", async (original) => {
  class WebGLRenderer {
    debug = {};
    domElement: HTMLCanvasElement;
    constructor({ canvas }: { canvas: HTMLCanvasElement }) {
      this.domElement = canvas;
    }
    compile() {}
    setPixelRatio() {}
    setSize() {}
    render(_: unknown, camera: unknown) {
      drawn.camera = camera;
    }
    alpha = 1;
    setClearAlpha(alpha: number) {
      this.alpha = alpha;
    }
    clear() {
      drawn.ground = this.alpha;
    }
    clearDepth() {}
    dispose() {}
    forceContextLoss() {}
  }
  return { ...(await original<typeof import("three")>()), WebGLRenderer };
});

const WIDTH = 1440;
const HEIGHT = 900;
const on = <T extends Element>(selector: string) =>
  document.querySelector<T>(selector)!;

/** Where things are on the page, or on the screen if they're fixed there. */
const page: Record<string, [x: number, y: number, w: number, h: number]> = {
  "[href='/top/languages']": [70, 510, 210, 54],
  "[href='/top/countries']": [300, 510, 200, 54],
  h1: [70, 110, 1300, 60],
  ".tp-wall": [70, 200, 1300, 260],
  "[href='/top/go']": [70, 200, 640, 130],
  "[href='/top/rust']": [710, 200, 660, 130],
  "[href='/top/zig']": [70, 330, 640, 130],
  ".tp-flags": [70, 200, 1300, 200],
  "[href='/top/country/india']": [70, 200, 180, 200],
  "[href='/top/country/india'] svg": [70, 200, 180, 120],
  ".more": [70, 1500, 300, 80],
};
const fixed: typeof page = {
  ".site-navbar": [0, 0, WIDTH, 78],
  ".buddy-button": [1290, 780, 64, 104],
};

const NAV = `<nav class="site-navbar"><a href="/leaderboard">Leaderboard</a></nav>`;
const HUB = `${NAV}
  <main>
    <header class="tp-hub">
      <div class="nd-stage"></div>
      <div hidden class="tp-keys"><a href="/top/swift">Swift</a></div>
      <h1>Most followed devs</h1>
      <p class="nd-note">Sorted by GitHub followers.</p>
      <div class="tp-options">
        <a href="/top/languages" style="background: #2edc6d">Pick a language</a>
        <a href="/top/countries" style="--line: #22d8ff">Pick a country</a>
      </div>
    </header>
  </main>`;
const LANGUAGES = `${NAV}
  <main>
    <div class="tp-pick">
      <h1>Pick a language</h1>
      <ul class="tp-wall">
        <li><a href="/top/go">Go</a></li>
        <li><a href="/top/rust">Rust</a></li>
        <li><a href="/top/zig"><b>Zig</b></a></li>
      </ul>
    </div>
  </main>`;
const COUNTRIES = `${NAV}
  <main>
    <div class="tp-pick">
      <h1>Pick a country</h1>
      <ul class="tp-flags">
        <li><a href="/top/country/india"><svg></svg>India</a></li>
        <li><a href="/top/country/atlantis">Atlantis</a></li>
      </ul>
    </div>
  </main>`;
const LIST = `${NAV}
  <main>
    <header class="tp-hero"><div class="nd-stage"></div></header>
    <ul class="tp-wall"><li><a href="/top/zig" class="more">Zig</a></li></ul>
  </main>`;
const PAGES: Record<string, string> = {
  "/top": HUB,
  "/top/languages": LANGUAGES,
  "/top/countries": COUNTRIES,
};
/** His place on a screen of tiles: on the first one, beside the heading. */
const PERCH = { x: 412, y: 204 };
const CORNER = `
  <div class="buddy-dock" data-solid><button class="buddy-button"></button></div>`;

const board: Sight = {
  x: 900,
  y: 400,
  height: 90,
  yaw: 0.2,
  pitch: 0.6,
  lean: 0,
};
let endScene = () => {};
/** The page's own scene, with him in it. It scrolls away with the page. */
const scene = (host: Partial<Host> = {}) => {
  endScene();
  endScene = hostBit({
    sight: () => ({ ...board, y: board.y - window.scrollY }),
    ...host,
  });
  sendBuddyAway();
};

/** An animation was undone. */
const cancelled = vi.fn();
const open = vi.fn();
const warm = vi.fn();
let guide: Guide;
const seconds = (s: number) => vi.advanceTimersByTime(s * 1000);

/** A click as the browser makes it. True if it was left to the page. */
function press(selector: string, init: MouseEventInit = {}) {
  let left = false;
  document.addEventListener(
    "click",
    (event) => {
      left = !event.defaultPrevented;
      event.preventDefault(); // There's nowhere to go in here.
    },
    { once: true }
  );
  on(selector).dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, ...init })
  );
  return left;
}

const canvas = () => on<HTMLCanvasElement>(".tp-guide");
/** Where his feet are on the screen. */
const feet = () => {
  const { x, y } = new Vector3().project(drawn.camera as Camera);
  return {
    x: Math.round(((x + 1) / 2) * WIDTH),
    y: Math.round(((1 - y) / 2) * HEIGHT),
  };
};
const scrollBy = (y: number) => {
  window.scrollY += y;
};
/** The browser's Back button, with the page where it was before. */
const goBack = (y: number) => {
  dispatchEvent(new PopStateEvent("popstate"));
  window.scrollY = y;
};
/** The next page is on the screen. */
const arrive = (path: string) => {
  endScene();
  on("main").parentElement!.innerHTML = PAGES[path] ?? LIST;
  guide.arrived(path);
};

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  document.body.innerHTML = `<div>${HUB}</div>${CORNER}`;
  history.replaceState(null, "", "/top");
  window.scrollY = 0;
  vi.stubGlobal("innerWidth", WIDTH);
  vi.stubGlobal("innerHeight", HEIGHT);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("scrollTo", ({ top }: ScrollToOptions) => {
    window.scrollY = top!;
  });
  Object.defineProperty(document.documentElement, "scrollHeight", {
    configurable: true,
    value: 3000,
  });
  const boxOf = (element: Element) => {
    if (!element.isConnected) return new DOMRect();
    const find = (places: typeof page) =>
      Object.entries(places)
        .filter(([selector]) => element.matches(selector))
        .at(-1)?.[1];
    const held = find(fixed);
    const [x, y, w, h] = held ?? find(page) ?? [0, 0, 0, 0];
    return new DOMRect(x, held ? y : y - window.scrollY, w, h);
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return boxOf(this);
    }
  );
  // The words of a heading, not its whole line.
  Range.prototype.getBoundingClientRect = function () {
    const { x, y, height } = boxOf(this.startContainer as Element);
    return new DOMRect(x, y, 280, height);
  };
  Element.prototype.animate = vi.fn(
    () => ({ cancel: cancelled }) as unknown as Animation
  );
  const size = (value: number) => ({ configurable: true, get: () => value });
  Object.defineProperties(HTMLCanvasElement.prototype, {
    clientWidth: size(WIDTH),
    clientHeight: size(HEIGHT),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
  } as unknown as null);

  setBuddyPresent(true);
  scene();
  guide = createGuide(() => 0.5, { open, warm });
});

afterEach(() => {
  guide.dispose();
  endScene();
  bringBuddyHome();
  setBuddyPresent(false);
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("a button", () => {
  it("has him on it first, and then on its screen of tiles", () => {
    expect(press("[href='/top/countries']")).toBe(false);
    expect(warm).toHaveBeenCalledWith("/top/countries");
    expect(bitIsOut()).toBe(true);
    seconds(0.8);
    expect(feet()).toEqual({ x: 400, y: 514 });
    expect(open).not.toHaveBeenCalled();

    // He stays there until the next screen has come.
    seconds(1);
    expect(open.mock.calls).toEqual([["/top/countries"]]);
    expect(feet()).toEqual({ x: 400, y: 514 });
    arrive("/top/countries");
    // He takes off from there, although the button is gone.
    seconds(0.05);
    expect(feet()).toEqual({ x: 400, y: 514 });
    seconds(0.2);
    expect(feet().y).toBeLessThan(514);
    expect(feet().x).toBeGreaterThan(223);
    seconds(2);
    // The first tile ends before the heading does.
    expect(feet()).toEqual({ x: 223, y: 204 });
    expect(canvas().hidden).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("has the page behind it from the first picture on", () => {
    press("[href='/top/countries']");
    seconds(0.1);
    expect(drawn.ground).toBe(0);
  });

  it("goes to the last one pressed", () => {
    press("[href='/top/languages']");
    seconds(0.3);
    press("[href='/top/countries']");
    seconds(3);
    expect(open.mock.calls).toEqual([["/top/countries"]]);
  });

  it("opens once, however often it's pressed", () => {
    for (let i = 0; i < 4; i++) {
      expect(press("[href='/top/languages']")).toBe(false);
      seconds(0.5);
    }
    seconds(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["in mid-air", 0.4],
    ["when the next screen is on its way", 1.5],
  ])("is called off by Back %s", (_, when) => {
    press("[href='/top/languages']");
    seconds(when);
    const opened = open.mock.calls.length;
    goBack(0);
    seconds(3);
    expect(open).toHaveBeenCalledTimes(opened);
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toEqual({ away: true, from: null });
  });

  it("gives its screen back when the next one never comes", () => {
    press("[href='/top/languages']");
    seconds(2);
    expect(cancelled).not.toHaveBeenCalled();
    seconds(10);
    // The scene, the title, the note and the other button.
    expect(cancelled).toHaveBeenCalledTimes(4);
    expect(getTrip()).toEqual({ away: true, from: null });
  });

  it("doesn't open over another page that was pressed after it", () => {
    press("[href='/top/languages']");
    seconds(0.2);
    expect(press("[href='/leaderboard']")).toBe(true);
    seconds(4);
    expect(open).not.toHaveBeenCalled();
  });

  it("throws up blocks in a colour that can be drawn", () => {
    const warned = vi.spyOn(console, "warn");
    press("[href='/top/countries']");
    seconds(1);
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("a screen of tiles", () => {
  it("has him on it for somebody who comes straight to it", () => {
    bringBuddyHome();
    arrive("/top/languages");
    expect(bitIsOut()).toBe(true);
    seconds(2);
    expect(feet()).toEqual(PERCH);
  });

  it("is left alone when he was told to hide", () => {
    bringBuddyHome();
    setBuddyPresent(false);
    arrive("/top/languages");
    expect(bitIsOut()).toBe(false);
    expect(canvas().hidden).toBe(true);

    // Called back, or only built now.
    setBuddyPresent(true);
    seconds(2);
    expect(feet()).toEqual(PERCH);
  });

  it("doesn't get him when he turns up on another page", () => {
    bringBuddyHome();
    setBuddyPresent(false);
    arrive("/top/languages");
    arrive("/top/rust");
    setBuddyPresent(true);
    expect(bitIsOut()).toBe(false);
  });

  it("has him on it again when Back leads there", () => {
    guide.dispose();
    arrive("/top/rust");
    scene();
    // The router was there first, and shows the page right away.
    const back = () => {
      history.replaceState(null, "", "/top/languages");
      arrive("/top/languages");
    };
    addEventListener("popstate", back, { once: true });
    guide = createGuide(() => 0.5, { open, warm });
    goBack(0);
    seconds(3);
    expect(feet()).toEqual(PERCH);
    expect(bitIsOut()).toBe(true);
  });

  it("keeps him on it in every frame while the visitor scrolls", () => {
    arrive("/top/languages");
    seconds(5);
    const { y } = feet();
    for (let i = 1; i <= 12; i++) {
      scrollBy(-9);
      seconds(1 / 60);
      expect(feet().y).toBe(y + i * 9);
      // On the page itself, for the pictures in between.
      expect(canvas().style.position).toBe("absolute");
      expect(canvas().style.top).toBe(`${window.scrollY}px`);
    }

    // And on the screen again to leave.
    press("[href='/top/zig']");
    seconds(0.1);
    expect(canvas().style.position).toBe("");
    expect(canvas().style.top).toBe("");
  });

  it("sends him to his corner when it's scrolled away, and lets him land first", () => {
    arrive("/top/languages");
    seconds(3);
    scrollBy(700);
    seconds(0.3);
    expect(getTrip().away).toBe(true);
    seconds(2);
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toMatchObject({ away: false, landed: true });
    expect(canvas().hidden).toBe(true);
  });

  it("gives him back to the scene when Back leads there", () => {
    arrive("/top/languages");
    seconds(3);
    goBack(0);
    arrive("/top");
    seconds(3);
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toEqual({ away: true, from: null });
  });
});

describe("a tile", () => {
  const RUST = "[href='/top/rust']";
  beforeEach(() => {
    arrive("/top/languages");
    seconds(2);
  });

  it("opens its list once, when the page is out of sight", () => {
    expect(press(RUST)).toBe(false);
    expect(warm).toHaveBeenCalledWith("/top/rust");
    seconds(0.4);
    expect(open).not.toHaveBeenCalled();
    expect(canvas().dataset.cover).toBeUndefined();

    seconds(1.4);
    expect(open.mock.calls).toEqual([["/top/rust"]]);
    expect(canvas().dataset.cover).toBe("shut");
    seconds(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("puts him into the list's scene and gives the page back", () => {
    press(RUST);
    seconds(2);
    arrive("/top/rust");
    // Smooth scrolling hasn't reached the top yet.
    window.scrollY = 78;
    seconds(0.5);
    expect(canvas().dataset.cover).toBe("shut");

    const expected = vi.fn();
    scene({ expect: expected });
    seconds(0.2);
    expect(expected).toHaveBeenCalledTimes(1);
    expect(canvas().dataset.cover).toBe("open");
    expect(window.scrollY).toBe(0);
    seconds(2);
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toEqual({ away: true, from: null });
    expect(canvas().hidden).toBe(true);
    expect(canvas().dataset.cover).toBeUndefined();
  });

  it("doesn't wait for a scene the list doesn't have", () => {
    press(RUST);
    seconds(2);
    arrive("/top/rust");
    on(".nd-stage").remove();
    seconds(0.2);
    expect(canvas().dataset.cover).toBe("open");
    seconds(2);
    expect(getTrip()).toMatchObject({ away: false, landed: true });
  });

  it("gives up on a list that never comes", () => {
    press(RUST);
    seconds(8);
    expect(canvas().dataset.cover).toBe("shut");
    seconds(4);
    expect(canvas().dataset.cover).toBeUndefined();
    expect(bitIsOut()).toBe(false);
  });

  it("drops him with the floor when the list is still loading behind it", () => {
    press(RUST);
    seconds(2);
    arrive("/top/rust");
    // That screen has a Bit of its own, and hides the corner.
    on("main").innerHTML = `<div class="run-view"></div>`;
    vi.spyOn(on(".buddy-button"), "getBoundingClientRect").mockReturnValue(
      new DOMRect()
    );
    seconds(7.7);
    expect(canvas().dataset.cover).toBe("open");
    expect(feet().x).toBe(WIDTH / 2);
    expect(feet().y).toBeGreaterThan(HEIGHT * 0.6);
    seconds(1);
    expect(getTrip()).toEqual({ away: false, from: null, landed: true });
  });

  it("keeps the page where it is under the floor", () => {
    const scrolled = vi.fn();
    addEventListener("wheel", scrolled);
    const turn = () => {
      const event = new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
      });
      canvas().dispatchEvent(event);
      return event.defaultPrevented;
    };
    press(RUST);
    seconds(1);
    expect(turn()).toBe(true);
    expect(scrolled).not.toHaveBeenCalled();
    removeEventListener("wheel", scrolled);
  });

  it("doesn't open over another page that was pressed after it", () => {
    press(RUST);
    seconds(0.2);
    expect(press("[href='/leaderboard']")).toBe(true);
    seconds(4);
    expect(open).not.toHaveBeenCalled();
    expect(bitIsOut()).toBe(false);
  });

  it("goes on from where he is when another is pressed in mid-air", () => {
    press("[href='/top/zig']");
    seconds(0.3);
    const before = feet();
    // The next frame is dated a little before this press.
    const now = performance.now() + 20;
    vi.spyOn(performance, "now").mockReturnValueOnce(now);
    press("[href='/top/go']");
    seconds(1 / 60);
    const after = feet();
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(40);
  });

  it("is called off by Back", () => {
    press(RUST);
    seconds(0.8);
    goBack(0);
    arrive("/top");
    seconds(4);
    expect(open).not.toHaveBeenCalled();
    expect(canvas().hidden).toBe(true);
    expect(getTrip()).toEqual({ away: true, from: null });
  });

  it("doesn't leave him in the corner when the visitor is back at the scene first", () => {
    arrive("/top/rust");
    seconds(3);
    window.scrollY = 1000;
    press(".more");
    seconds(0.2);
    goBack(1000);
    seconds(0.6);
    window.scrollY = 0;
    seconds(3);
    expect(open).not.toHaveBeenCalled();
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toEqual({ away: true, from: null });
  });

  it("opens the last one pressed", () => {
    press(RUST);
    seconds(0.2);
    // On what's inside the link, as clicks are.
    press("[href='/top/zig'] b");
    seconds(3);
    expect(open.mock.calls).toEqual([["/top/zig"]]);
  });

  it("is hidden under its own blocks, and back afterwards", () => {
    arrive("/top/countries");
    seconds(2);
    press("[href='/top/country/india']");
    const flag = on<SVGElement>("[href='/top/country/india'] svg");
    seconds(1.5);
    expect(flag.style.visibility).toBe("hidden");
    seconds(12);
    expect(flag.style.visibility).toBe("");
  });

  it("starts from the corner when he's there", () => {
    scrollBy(700);
    seconds(3);
    expect(getTrip().away).toBe(false);
    scrollBy(-700);
    press(RUST);
    expect(getTrip()).toMatchObject({ away: true, borrowed: true });
    seconds(2);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("opens by the key on the board when that's what was pressed", () => {
    arrive("/top");
    seconds(3);
    const tile = {
      x: 800,
      y: 500,
      right: { x: 90, y: 20 },
      up: { x: -9, y: 40 },
    };
    const key = vi.fn(() => ({ ...board, tile }));
    scene({ key });
    expect(press("[href='/top/swift']")).toBe(false);
    expect(key).toHaveBeenCalledWith("/top/swift");
    seconds(2);
    expect(open.mock.calls).toEqual([["/top/swift"]]);
  });

  it("opens the list all the same when the graphics are taken away", () => {
    press(RUST);
    seconds(0.2);
    canvas().dispatchEvent(new Event("webglcontextlost"));
    expect(open.mock.calls).toEqual([["/top/rust"]]);
    expect(canvas()).toBeNull();
    expect(bitIsOut()).toBe(false);
    // And from then on it's a link.
    expect(press(RUST)).toBe(true);
  });
});

describe("links he leaves alone", () => {
  it.each([
    ["in a new tab", { ctrlKey: true }],
    ["in a new tab on a Mac", { metaKey: true }],
    ["in a new window", { shiftKey: true }],
    ["with the middle button", { button: 1 }],
  ])("opens them %s", (_, init) => {
    expect(press("[href='/top/languages']", init)).toBe(true);
    expect(bitIsOut()).toBe(false);
    arrive("/top/languages");
    seconds(2);
    expect(press("[href='/top/rust']", init)).toBe(true);
    seconds(2);
    expect(feet()).toEqual(PERCH);
  });

  it("opens a tile he can't get to, or has no picture of", () => {
    arrive("/top/countries");
    seconds(2);
    expect(press("[href='/top/country/atlantis']")).toBe(true);
    // Below the screen, on a page without a board.
    arrive("/top/rust");
    expect(press(".more")).toBe(true);
    seconds(2);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("leaving", () => {
  it("drops everything when the visitor goes to another page", () => {
    arrive("/top/languages");
    seconds(2);
    press("[href='/top/rust']");
    seconds(0.2);
    arrive("/top");
    seconds(4);
    expect(open).not.toHaveBeenCalled();
    expect(bitIsOut()).toBe(false);
    expect(canvas().hidden).toBe(true);
  });

  it("sends him to the next page's corner from where he was", () => {
    arrive("/top/languages");
    seconds(3);
    guide.dispose();
    expect(canvas()).toBeNull();
    expect(getTrip().away).toBe(false);
    expect(getTrip().from).toMatchObject({ height: 104 });
    guide.dispose();
  });
});
