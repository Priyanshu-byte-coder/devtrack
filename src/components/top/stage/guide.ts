import * as THREE from "three";
import {
  bitIsOut,
  bringBuddyHome,
  getHost,
  getTrip,
  isBuddyPresent,
  returnBit,
  subscribeTrip,
  takeBit,
  type Sight,
  type Tile,
} from "@/components/buddy/flight";
import { DISTANCE, FOV, PITCH, lightBit } from "@/components/buddy/bitStage";
import { BIT_HEIGHT } from "@/components/landing/arcade/stage/bit";
import { releaseRenderer } from "@/components/nd/stage/releaseRenderer";
import { createAcrobat, flight } from "./acrobat";
import { FLOOR_PITCH, FLOOR_Y, createCarpet, pictureOf } from "./carpet";
import { createDust, createShade } from "./feet";
import { clear, deal, press, ripple, scatter } from "./nudge";

/**
 * Seconds he runs on the floor at least, and at most. Until the list is there
 * the floor is its loading screen, and some have to be fetched from GitHub.
 */
const HOLD = 0.5;
const PATIENCE = 8;
/** Seconds from the floor to the list's hill. */
const HOP = 0.9;
/** Seconds a list's own scene gets once the list itself is there. */
const SCENE = 1.6;

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (t: number) => t * t * (3 - 2 * t);

export interface Guide {
  /** The page at this path is on the screen now. */
  arrived(path: string): void;
  dispose(): void;
}

interface Leap {
  from: Sight;
  /** Read every frame: he lands where it is by then. */
  to: () => Sight;
  begun: number;
  crouch: number;
  time: number;
  /** Pixels he rises above the straight line there. */
  rise: number;
  /** How much closer to the viewer he comes on the way. */
  swell: number;
  flips: number;
  /** Turned already, when he changes his mind in mid-air. */
  turned: number;
  land: () => void;
}

interface Journey {
  href: string;
  /** The hero on the screen when he set off. */
  old: Element | null;
  opened: number;
  /** The list's address is the page's address now. */
  there: boolean;
  seen: number;
}

/**
 * Bit shows the way on the top developers pages. He leaves the board (or his
 * corner) for whatever was pressed and lands on it, on the page itself: on a
 * button, and then he jumps over to its screen of tiles; on a tile, whose
 * picture opens into a floor that fills the screen until the list is there.
 *
 * Everything here works on top of plain links. Without this scene, with
 * reduced motion or with a modifier key they do what links do.
 */
export function createGuide(
  random: () => number,
  /** Opens a list, and gets it ready beforehand. */
  { open, warm }: { open(href: string): void; warm(href: string): void }
): Guide {
  const canvas = document.createElement("canvas");
  canvas.className = "tp-guide";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    failIfMajorPerformanceCaveat: true,
  });
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  renderer.autoClear = false;
  // Or the first picture would be cleared to black.
  renderer.setClearAlpha(0);
  document.body.append(canvas);

  /* ------------------------------------------------------------- scene */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  lightBit(renderer, scene);
  const bit = createAcrobat(random);
  const shade = createShade();
  const dust = createDust(random);
  scene.add(shade.mesh, dust.mesh, bit.root);
  const carpet = createCarpet(random);

  /* ------------------------------------------------------------- state */
  const now = () => performance.now() / 1000;
  let clock = now();
  let width = 1;
  let height = 1;
  /** How he looks now. */
  let sight: Sight = {
    x: 0,
    y: 0,
    height: 104,
    yaw: 0,
    pitch: PITCH,
    lean: 0,
  };
  /** What he stands on, while he isn't on his way. */
  let stand: (() => Sight) | null = null;
  /** He's at his wall: part of the page for now, and scrolls with it. */
  let settled = false;
  let leap: Leap | null = null;
  let journey: Journey | null = null;
  /** What was pressed, until it's opened. */
  let wanted: string | null = null;
  /** The page that was on the screen last, as far as he was told. */
  let here = "";
  /** The screen of tiles that waits for him to turn up in his corner. */
  let vacant: string | null = null;
  /** The screen of tiles he opened, until it's there. */
  let errand: { href: string; opened: number } | null = null;
  let turned = 0;
  let landedAt = -9;
  let weight = 0;
  let later: Array<{ at: number; run: () => void }> = [];
  let undo: Array<() => void> = [];
  const pointer = { x: 0, y: 0 };

  const after = (seconds: number, run: () => void) =>
    void later.push({ at: clock + seconds, run });

  const resize = () => {
    canvas.hidden = false;
    if (canvas.clientWidth === width && canvas.clientHeight === height) return;
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    // Sharp, but never more than a big screen's worth of pixels.
    renderer.setPixelRatio(
      Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.5e6 / (width * height)))
    );
    renderer.setSize(width, height, false);
    carpet.resize(width, height);
  };

  /* ------------------------------------------------------------ places */
  /** As tall as in his corner (--bit in globals.css). */
  const tall = () => (matchMedia("(max-width: 767px)").matches ? 66 : 104);
  /** Where the page's own bar ends. */
  const bar = () =>
    Math.max(
      0,
      ...Array.from(
        document.querySelectorAll(".dash-top, .site-navbar"),
        (element) => element.getBoundingClientRect().bottom
      )
    );
  const inView = ({ x, y }: Sight) =>
    x > -20 && x < width + 20 && y > bar() + 24 && y < height + 10;

  /** On the top edge of something on the page, `at` of its width along. */
  const onTop = (element: Element, at = 0.5) => {
    let box = element.getBoundingClientRect();
    return (): Sight => {
      // Gone with its page, but he takes off from where it was.
      if (element.isConnected) box = element.getBoundingClientRect();
      const x = box.left + box.width * at;
      return {
        x,
        // Never up behind the page's bar.
        y: Math.min(Math.max(box.top + 4, bar() + tall()), box.bottom - 6),
        height: tall(),
        yaw: x < width / 2 ? 0.3 : -0.3,
        pitch: PITCH,
        lean: 0,
      };
    };
  };

  /** In his corner, now or later. Null while there's none on the screen. */
  const inCorner = (): Sight | null => {
    const box = document
      .querySelector(".buddy-dock[data-solid] .buddy-button")
      ?.getBoundingClientRect();
    return box?.width
      ? {
          x: box.left + box.width / 2,
          y: box.bottom,
          // He may be just popping up there.
          height: Math.max(box.height, tall()),
          yaw: -0.32,
          pitch: PITCH,
          lean: 0,
        }
      : null;
  };

  const onFloor = (): Sight => ({
    x: width / 2,
    y: height * FLOOR_Y,
    height: Math.min(height * 0.36, width * 0.62),
    yaw: 0.28,
    // A little lower than the floor is seen from, or his cap hides his face.
    pitch: FLOOR_PITCH - 0.2,
    lean: 0,
  });

  /* -------------------------------------------------------------- moves */
  /** He's here from now on, from wherever he was. */
  const take = (toward: Sight) => {
    if (bitIsOut()) return;
    const seen = getTrip().away ? getHost()?.sight() : inCorner();
    // Not to be seen anywhere: he drops in from above.
    sight = seen && inView(seen) ? { ...seen } : { ...toward, y: -20 };
    bit.face(sight.yaw);
    turned = 0;
    landedAt = -9;
    takeBit();
    wake();
  };

  const leapTo = (
    to: () => Sight,
    land: () => void,
    options: Partial<Pick<Leap, "time" | "rise" | "swell" | "flips">> = {}
  ) => {
    settled = false;
    const goal = to();
    const way = Math.hypot(goal.x - sight.x, goal.y - sight.y);
    const aloft = leap !== null && clock > leap.begun + leap.crouch;
    leap = {
      from: { ...sight },
      to,
      begun: clock,
      crouch: aloft ? 0 : 0.07,
      time: 0.42 + Math.min(0.34, way / 2400),
      rise: Math.min(way * 0.2 + 60, 230),
      swell: Math.min(0.3, way / 2200),
      flips: way > 150 ? 1 : 0,
      turned: aloft ? turned : 0,
      land,
      ...options,
    };
    // Only as high as he stays in the picture.
    const top = carpet.active ? 0 : bar();
    for (let p = 0.1; p < 0.95; p += 0.1) {
      const { up, y, height: size } = along(leap, goal, p);
      leap.rise = Math.min(leap.rise, (y - size * 0.92 - top) / up);
    }
    leap.rise = Math.max(leap.rise, 24);
  };

  /** Part of the way there: his place on the straight line, and his size. */
  const along = ({ from, swell }: Leap, goal: Sight, p: number) => {
    const q = flight(p);
    const up = 4 * q * (1 - q);
    return {
      up,
      x: lerp(from.x, goal.x, q),
      y: lerp(from.y, goal.y, q),
      height: lerp(from.height, goal.height, q) * (1 + swell * up),
    };
  };

  /** Everything he was up to is off. */
  const begin = () => {
    clock = now();
    resize();
    later = [];
    wanted = errand = null;
    undo.forEach((back) => back());
    undo = [];
  };

  /* -------------------------------------------------------------- trips */
  /** Onto one of the two buttons, and then to its screen of tiles. */
  const lead = (button: HTMLAnchorElement) => {
    begin();
    const href = button.getAttribute("href") ?? "";
    wanted = href;
    const top = onTop(button);
    take(top());
    warm(href);
    leapTo(top, () => {
      press(button);
      // An outlined button's own colour is its line (new-design.css).
      const style = getComputedStyle(button);
      const line = style.getPropertyValue("--line").trim();
      dust.puff(line || style.backgroundColor, sight, clock);
      // Only the button he's on is left of this screen when the next one comes.
      const rest = document.querySelectorAll(
        ".tp-hub :is(.nd-stage, h1, .nd-note, .tp-options a)"
      );
      undo.push(clear(rest, button));
      after(0.3, () => {
        wanted = null;
        errand = { href, opened: clock };
        open(href);
      });
    });
  };

  /** To his place on a screen of tiles. False if this page isn't one. */
  const settle = (path: string): boolean => {
    const heading = document.querySelector(".tp-pick h1");
    const list = document.querySelector(".tp-pick :is(.tp-wall, .tp-flags)");
    if (!heading || !list) return false;
    const led = errand?.href === path;
    // Nobody called him, and he's still being built, or was told to hide.
    if (!bitIsOut() && !isBuddyPresent()) {
      vacant = path;
      return true;
    }
    begin();
    journey = null;
    drop();
    const perch = perchBy(heading, list);
    const goal = perch();
    take(goal);
    leapTo(
      perch,
      () => {
        settled = true;
        if (led) ripple(list, sight.x, sight.y);
        dust.puff("#9fb2d8", sight, clock);
      },
      led ? { time: 0.72, rise: height * 0.24, flips: 1 } : {}
    );
    // Only now: his way there is to where the tiles end up.
    if (led) deal(list, goal.x, goal.y);
    return true;
  };

  /** His place at a wall: up on its first row, beside the heading. */
  const perchBy = (heading: Element, list: Element) => {
    const text = document.createRange();
    text.selectNodeContents(heading);
    const x = text.getBoundingClientRect().right + tall() * 0.5 + 10;
    const tiles = [...list.querySelectorAll("a")];
    const first = tiles[0].getBoundingClientRect().top;
    const tile =
      tiles.find((a) => {
        const box = a.getBoundingClientRect();
        return Math.abs(box.top - first) < 12 && box.right > x;
      }) ?? tiles[0];
    const box = tile.getBoundingClientRect();
    return onTop(tile, clamp((x - box.left) / box.width, 0.15, 0.85));
  };

  /** Onto a tile, and through it to its list. False if he can't get there. */
  const pick = (link: HTMLAnchorElement): boolean => {
    const href = link.getAttribute("href") ?? "";
    const picture = pictureOf(href);
    if (!picture) return false;
    const box = link.getBoundingClientRect();
    const onPage = box.bottom > bar() + 30 && box.top < innerHeight - 30;
    // The board has a key for every tile, and presses these links too.
    const onKey = () => (onPage ? null : (getHost()?.key?.(href) ?? null));
    const spot = onKey();
    if (!onPage && !spot) return false;

    begin();
    wanted = href;
    const goal = spot ? () => onKey() ?? spot : onTop(link);
    take(goal());
    warm(href);
    leapTo(goal, () => {
      const color = picture[0].color;
      dust.puff(color, sight, clock);
      let source: Tile;
      if (spot) source = (onKey() ?? spot).tile;
      else {
        const flag = link.querySelector<SVGElement>(".tp-flags svg");
        const face = flag ?? link;
        const { left, top, width: w, height: h } = face.getBoundingClientRect();
        source = {
          x: left + w / 2,
          y: top + h / 2,
          right: { x: w, y: 0 },
          up: { x: 0, y: -h },
        };
        const tile = link.closest("li");
        if (tile?.parentElement) scatter(tile.parentElement, tile);
        press(link);
        face.style.visibility = "hidden";
        undo.push(() => (face.style.visibility = ""));
      }
      carpet.lift(picture, source, clock);
      canvas.dataset.cover = "shut";
      journey = {
        href,
        old: document.querySelector(".tp-hero"),
        opened: -1,
        there: false,
        seen: -1,
      };
      leapTo(onFloor, () => carpet.strike(clock), {
        time: 0.68,
        rise: height * 0.2,
        swell: 0.1,
        flips: 1,
      });
    });
    return true;
  };

  /** The page has a scene of its own, which is where he lives then. */
  const staged = () => document.querySelector(".nd-stage") !== null;
  /** And it's on the screen, as useBitOnStage.ts sees it. */
  const onStage = () => staged() && scrollY < innerHeight * 0.4;

  /** The list is there, or he has waited long enough. */
  const ready = (trip: Journey) => {
    const hero = document.querySelector(".tp-hero");
    const fresh = trip.there && hero !== null && hero !== trip.old;
    if (fresh && trip.seen < 0) trip.seen = clock;
    return (
      clock - landedAt > HOLD &&
      ((fresh && (getHost()?.sight() || !staged())) ||
        (trip.seen >= 0 && clock - trip.seen > SCENE) ||
        clock - trip.opened > PATIENCE)
    );
  };

  /** The floor drops away. */
  const drop = () => {
    carpet.fall(clock);
    if (canvas.dataset.cover) canvas.dataset.cover = "open";
  };

  /** He goes where he belongs on this page. */
  const leave = () => {
    journey = wanted = errand = null;
    later = [];
    undo.forEach((back) => back());
    undo = [];
    drop();
    const host = getHost();
    host?.expect?.(HOP);
    const seen = host?.sight();
    if (seen && (host?.expect || inView(seen))) {
      let last = seen;
      leapTo(
        () => (last = getHost()?.sight() ?? last),
        () => {
          stand = null;
          returnBit("scene");
        },
        { time: HOP - 0.07, rise: height * 0.16, swell: 0, flips: 1 }
      );
    } else if (inCorner() && !onStage()) {
      let last = sight;
      leapTo(
        () => (last = inCorner() ?? last),
        () =>
          after(0.4, () => {
            // The visitor was faster, and is back at his scene.
            if (onStage()) return leave();
            stand = null;
            returnBit("corner");
          })
      );
    } else {
      // Nowhere to be seen yet, so he drops out of the picture: his scene is
      // still being built, or the page is, with a Bit of its own (bit-run.js).
      leapTo(
        () => ({ ...sight, x: width / 2, y: height * 1.5 }),
        () => {
          stand = null;
          returnBit(staged() ? "scene" : "corner");
        },
        { time: 0.6, rise: 60, swell: 0, flips: 0 }
      );
    }
  };

  /* --------------------------------------------------------------- loop */
  let frameId = 0;
  let drawnAt = 0;
  let drawnTop = 0;
  const wake = () => {
    if (frameId) return;
    drawnAt = now();
    frameId = requestAnimationFrame(frame);
  };
  const sleep = () => {
    frameId = 0;
    canvas.hidden = true;
    // Its picture is as big as the screen: only kept while there is one.
    renderer.setSize((width = 1), (height = 1), false);
    delete canvas.dataset.cover;
    canvas.removeAttribute("style");
    undo.forEach((back) => back());
    undo = [];
  };

  const frame = (ms: number) => {
    frameId = 0;
    // A frame can be dated a little before the press that came just ahead of it.
    clock = Math.max(clock, ms / 1000);
    // Drawn once more in the frame he's handed over in, so he never blinks.
    const mine = bitIsOut();
    if (!mine && !carpet.active) return sleep();
    frameId = requestAnimationFrame(frame);
    // Standing around needs no more than 30 frames a second, but when the page
    // moves, he moves with it.
    const busy =
      leap ||
      later.length ||
      carpet.active ||
      scrollY !== drawnTop ||
      clock - landedAt < 1;
    if (!busy && clock - drawnAt < 0.03) return;
    const dt = clamp(clock - drawnAt, 0, 0.1);
    drawnAt = clock;
    drawnTop = scrollY;

    // A finger moves the page before this loop hears of it. Held to the screen
    // he'd jump about on his tile, so there his picture is on the page itself.
    const pinned = settled;
    canvas.style.position = pinned ? "absolute" : "";
    resize();
    const due = later.filter(({ at }) => at <= clock);
    later = later.filter(({ at }) => at > clock);
    due.forEach(({ run }) => run());
    move();

    if (journey) {
      if (journey.opened < 0 && carpet.covers(clock)) {
        journey.opened = clock;
        wanted = null;
        open(journey.href);
      } else if (journey.opened >= 0 && !leap && ready(journey)) {
        // Smooth scrolling may still be on its way to the new page's top.
        if (journey.there) scrollTo({ top: 0, behavior: "instant" });
        leave();
      }
    } else if (errand) {
      if (clock - errand.opened > PATIENCE) leave();
    } else if (!leap && stand && !carpet.active) {
      // The wall has been scrolled away: up on the board or in his corner.
      if (sight.y > height + 8 || sight.y < bar() + tall() * 0.9) leave();
    }

    canvas.style.top = pinned ? `${scrollY}px` : "";
    const running = journey !== null && !leap;
    carpet.update(clock, dt, running ? 7 : 0);
    draw(dt, running, mine);
  };

  const move = () => {
    if (!leap) {
      if (stand) sight = stand();
      return;
    }
    const { from, to, begun, crouch, time, rise, flips } = leap;
    if (clock < begun + crouch) {
      if (stand) sight = leap.from = stand();
      return;
    }
    const goal = to();
    const p = clamp((clock - begun - crouch) / time, 0, 1);
    const { up, x, y, height: size } = along(leap, goal, p);
    turned = lerp(
      leap.turned,
      Math.PI * 2 * flips,
      smooth(clamp((p - 0.1) / 0.76, 0, 1))
    );
    sight = {
      x,
      y: y - rise * up,
      height: size,
      yaw: clamp((goal.x - from.x) / 260, -1, 1) * 1.15 || goal.yaw,
      pitch: lerp(from.pitch, goal.pitch, smooth(p)),
      lean: lerp(from.lean, goal.lean, smooth(p)),
    };
    if (p < 1) return;
    const { land } = leap;
    weight = Math.min(1, 0.45 + rise / 300);
    landedAt = clock;
    leap = null;
    stand = to;
    turned = 0;
    sight = goal;
    land();
  };

  const draw = (dt: number, running: boolean, mine: boolean) => {
    renderer.clear();
    if (carpet.active) {
      renderer.render(carpet.scene, carpet.camera);
      renderer.clearDepth();
    }
    if (mine) {
      const aloft = leap !== null && clock >= leap.begun + leap.crouch;
      const p = leap ? (clock - leap.begun - leap.crouch) / leap.time : 0;
      bit.pose({
        t: clock,
        dt,
        yaw: running ? 0.28 + Math.sin(clock * 1.3) * 0.25 : sight.yaw,
        aloft,
        turned,
        crouch:
          leap && !aloft
            ? Math.sin(((clock - leap.begun) / leap.crouch) * 1.57)
            : 0,
        stretch: aloft ? Math.abs(1 - 2 * p) : 0,
        landed: clock - landedAt,
        weight,
        running,
        // At a run he looks where he's going.
        look: running
          ? { x: 0, y: 0 }
          : {
              x: clamp((pointer.x - sight.x) / 420, -1, 1),
              y: clamp((pointer.y - sight.y + sight.height * 0.7) / 420, -1, 1),
            },
      });
      aim();
      renderer.render(scene, camera);
    }
  };

  /**
   * He is always drawn head-on and only then moved to his place, so he looks
   * the same all over the screen, and the same as in his corner.
   */
  const spot = new THREE.Vector3();
  const aim = () => {
    const scale = sight.height / BIT_HEIGHT;
    camera.fov = (Math.atan(height / 2 / scale / DISTANCE) * 360) / Math.PI;
    camera.aspect = width / height;
    camera.position.set(
      0,
      BIT_HEIGHT / 2 + DISTANCE * Math.sin(sight.pitch),
      DISTANCE * Math.cos(sight.pitch)
    );
    camera.lookAt(0, BIT_HEIGHT / 2, 0);
    camera.rotateZ(sight.lean);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    spot.set(0, 0, 0).project(camera);
    const { elements } = camera.projectionMatrix;
    elements[8] -= (sight.x / width) * 2 - 1 - spot.x;
    elements[9] -= 1 - (sight.y / height) * 2 - spot.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // His shadow stays on whatever he leaves, or is about to land on.
    let ground: { x: number; y: number } = sight;
    if (leap) {
      const goal = leap.to();
      const off = Math.hypot(sight.x - leap.from.x, sight.y - leap.from.y);
      const on = Math.hypot(sight.x - goal.x, sight.y - goal.y);
      ground = off < on ? leap.from : goal;
    }
    const above = Math.hypot(sight.x - ground.x, sight.y - ground.y);
    shade.set(
      (ground.x - sight.x) / scale,
      (sight.y - ground.y) / scale,
      clamp(1 - above / sight.height, 0, 1)
    );
    dust.update(clock, sight, scale);
  };

  /* -------------------------------------------------------------- input */
  const abort = new AbortController();
  const { signal } = abort;
  const plain = (event: MouseEvent) =>
    event.button === 0 &&
    !event.defaultPrevented &&
    !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

  // In the capture phase, so before next/link opens the list itself.
  document.addEventListener(
    "click",
    (event) => {
      const link = (event.target as Element | null)?.closest?.("a");
      if (!link || !plain(event)) return;
      if (link.closest(".tp-wall, .tp-flags, .tp-keys")) {
        // One at a time: on the floor he's on his way already.
        if (journey || pick(link)) event.preventDefault();
        return;
      }
      if (link.closest(".tp-options")) {
        event.preventDefault();
        // Pressed twice: he's on his way already.
        if (link.getAttribute("href") !== (wanted ?? errand?.href)) lead(link);
        return;
      }
      // To another page instead, and his list mustn't open over that.
      const elsewhere =
        link.origin === location.origin &&
        link.pathname !== location.pathname &&
        !link.target;
      if (wanted && elsewhere) leave();
    },
    { capture: true, signal }
  );
  addEventListener(
    "pointermove",
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    },
    { passive: true, signal }
  );
  // Now he's there, or called back.
  const unsubscribe = subscribeTrip(() => {
    if (!vacant || bitIsOut() || !isBuddyPresent()) return;
    const path = vacant;
    vacant = null;
    settle(path);
  });
  // Back or forward: whatever he was up to isn't wanted any more.
  addEventListener(
    "popstate",
    () => {
      // The router hears of it first. If the other page is on the screen by
      // now, he's on his way to his place there.
      if (!bitIsOut() || here === location.pathname) return;
      const busy = leap || journey || errand || later.length;
      begin();
      if (!busy) return;
      journey = null;
      if (leap) leap.land = () => {};
      // By then the browser has put the page where it was.
      after(0.05, leave);
    },
    { signal }
  );
  // Only gets there while the floor is shut: the page stays put under it.
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    { passive: false, signal }
  );

  let over = false;
  const quit = () => {
    if (over) return;
    over = true;
    abort.abort();
    unsubscribe();
    clearTimeout(rehearsal);
    cancelAnimationFrame(frameId);
    undo.forEach((back) => back());
    returnBit("scene");
    carpet.dispose();
    shade.dispose();
    dust.dispose();
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    canvas.remove();
    releaseRenderer(renderer);
  };
  // The browser took the graphics away: from now on links are just links.
  canvas.addEventListener(
    "webglcontextlost",
    () => {
      const href = wanted;
      quit();
      if (href) open(href);
    },
    { signal }
  );

  // Built in the background, and drawn once unseen when the page's own scene
  // has made its entrance: the graphics driver has work left to do for a first
  // picture, and would freeze the page for that just as he takes off.
  sleep();
  renderer.compile(scene, camera);
  renderer.compile(carpet.scene, carpet.camera);
  const rehearsal = window.setTimeout(() => {
    if (!canvas.hidden) return;
    renderer.render(scene, camera);
    renderer.render(carpet.scene, carpet.camera);
  }, 2500);

  return {
    arrived(path) {
      here = path;
      vacant = null;
      if (journey && path === journey.href) journey.there = true;
      else if (!settle(path) && bitIsOut() && (journey || stand || leap))
        leave();
    },
    dispose() {
      const mine = bitIsOut();
      quit();
      // Off to the next page's corner, from wherever he was.
      if (mine && !bringBuddyHome(sight)) bringBuddyHome();
    },
  };
}
