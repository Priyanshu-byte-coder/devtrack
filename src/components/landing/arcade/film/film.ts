import { loadFonts } from "@/components/nd/stage/loadFonts";
import {
  getTheme,
  subscribeTheme,
  THEME_COLORS,
  type Theme,
} from "@/components/theme/theme";
import { FACE_GRID, GLINTS, INK, MOODS, PAPER, type Mood } from "./faces";
import {
  BOUTS,
  DAYS,
  DUEL_END,
  DUEL_START,
  FINALE_START,
  FINAL_SCORE,
  FOLD,
  FOLD_SIZE,
  LANDED,
  MISSED,
  STILLS,
  SUBTITLES,
  WALKED,
  boutAt,
  clamp,
  hash,
  hill,
  hop,
  inOut,
  lerp,
  outCubic,
  posesAt,
  seg,
  shareAt,
  streakAt,
  walker,
  type Pose,
} from "./script";
import { WORD_COLUMNS, WORD_PIXELS, type WordPixel } from "./word";

/**
 * Draws the landing page's film (script.ts) on a 2D canvas. The scrollbar is
 * the playhead: everything on screen follows from one number, `t`, except the
 * blinking and where the eyes look. Flat squares only, so a frame is cheap.
 */

const GREEN = "#2fdc6c";
const ORANGE = "#ff7a2b";
const NAMES = ["You", "Your friend"];

/** What the site's theme changes. The pixel people look the same day and night. */
const SKIES = {
  dark: {
    back: THEME_COLORS.dark,
    text: PAPER,
    ground: "#20232f",
    emptyDay: "#10131c",
    noDays: "#191c27",
    card: "#0c0e16",
    yourScore: GREEN,
    theirScore: ORANGE,
  },
  light: {
    back: THEME_COLORS.light,
    text: INK,
    ground: "#b4c4e2",
    emptyDay: "#d0def4",
    noDays: "#cbd9f0",
    card: "#fbfdff",
    yourScore: "#0b7a35",
    theirScore: "#a84300",
  },
} satisfies Record<Theme, Record<string, string>>;

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => {
  const to = rgb(b);
  return `#${rgb(a)
    .map((v, i) =>
      Math.round(lerp(v, to[i], t))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
};

type Box = [x: number, y: number, w: number, h: number];
type Camera = [x: number, y: number, scale: number];

/** The year's squares: quieter days are closer to the background. */
const yearOn = (back: string) =>
  Array.from({ length: DAYS }, (_, day) => {
    const busy = hash(day, 3);
    if (day <= WALKED || busy >= 0.55) return GREEN;
    return mix(GREEN, back, busy < 0.25 ? 0.5 : 0.28);
  });

/** Everyone in the word, and when they drop into place: by column, floor up. */
const CAST = WORD_PIXELS.map((pixel, n) => {
  const h = hash(n, 11);
  const mood: Mood = h < 0.12 ? "happy" : h < 0.2 ? "half" : "open";
  return {
    ...pixel,
    n,
    mood,
    at: 16.62 + (pixel.x / WORD_COLUMNS) * 0.62 + ((9 - pixel.y) / 9) * 0.26,
  };
});
const placeOf = (x: number, y: number) =>
  CAST.find((c) => c.x === x && c.y === y) ?? CAST[0];
/** You end up in the V, your friend in the D: the letters in your colours. */
const YOUR_PLACE = placeOf(22, 4);
const FRIENDS_PLACE = placeOf(1, 4);

/** Eases its eyes to where it should look, and blinks between two feelings. */
interface Actor {
  mood: Mood;
  shown: Mood;
  x: number;
  y: number;
  shutUntil: number;
  nextBlink: number;
  moving: boolean;
}
const actor = (): Actor => ({
  mood: "open",
  shown: "open",
  x: 0,
  y: 0,
  shutUntil: 0,
  nextBlink: 0,
  moving: false,
});

export interface FilmOptions {
  /** The tall element that is scrolled through. */
  track: HTMLElement;
  /** The screen that stays put inside it. */
  view: HTMLElement;
  canvas: HTMLCanvasElement;
  from: number;
  to: number;
  /** Printed on the first pixel, so it shrinks with it. */
  hero?: HTMLElement;
  subtitle?: HTMLElement;
  /** Shown next to the result card. */
  duel?: HTMLElement;
  /** "Everyone makes", written above the word. */
  title?: HTMLElement;
  /** Shown once the word is complete. */
  ending?: HTMLElement;
}

export interface Film {
  dispose(): void;
  /** Scrolls through the film by itself until the visitor takes over. */
  play(): void;
  /** The first pixel is proud for a moment. */
  cheer(): void;
}

export function mountFilm(options: FilmOptions): Film | null {
  const { track, view, canvas, from, to, hero, subtitle, duel, title, ending } =
    options;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return null;
  const g = context;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const font =
    getComputedStyle(view).getPropertyValue("--font-game") || "monospace";

  let sky: (typeof SKIES)[Theme] = SKIES[getTheme()];
  let year = yearOn(sky.back);
  let W = 0;
  let H = 0;
  let bar = 0;
  let tall = false;
  let t = from;
  let time = 0;
  let last = 0;
  let frame = 0;
  let beat = 0;
  let tick = 0;
  /** Something changed that isn't the scroll position: draw again. */
  let stale = true;
  let started = false;
  let born = 0;
  let seen = 0;
  let pokedUntil = 0;
  let cheerUntil = 0;
  let waved = 0;
  let playing = false;
  let playhead = 0;
  let pointer: [number, number] | null = null;
  const look: [number, number] = [0, 0];
  const you = actor();
  const friend = actor();

  /* ── Drawing ── */

  const box = ([x, y, w, h]: Box, color: string) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const setFont = (size: number) => {
    g.font = `400 ${Math.round(size)}px ${font}`;
  };
  const widthOf = (text: string, size: number) => {
    setFont(size);
    return g.measureText(text).width;
  };
  /** `room` shrinks text that would be wider, such as a long username. */
  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = "left",
    alpha = 1,
    room = Infinity
  ) => {
    if (alpha <= 0) return;
    setFont(size * Math.min(1, room / Math.max(1, widthOf(text, size))));
    g.globalAlpha = alpha;
    g.textAlign = align;
    g.fillStyle = color;
    g.fillText(text, x, y);
    g.globalAlpha = 1;
  };
  /** (cx, cy) is the middle of the face; u and v the size of its pixels. */
  const face = (
    mood: Mood,
    cx: number,
    cy: number,
    u: number,
    lookX = 0,
    lookY = 0,
    v = u
  ) => {
    const left = cx + (lookX - 6) * u;
    const top = cy + (lookY - 5.5) * v;
    const put = (x: number, y: number, w: number, h: number) => {
      if (u < 4) {
        g.fillRect(left + x * u, top + y * v, w * u, h * v);
        return;
      }
      // Whole screen pixels, so neighbours meet without a seam.
      const l = Math.round(left + x * u);
      const tp = Math.round(top + y * v);
      const r = Math.round(left + (x + w) * u);
      g.fillRect(l, tp, r - l, Math.round(top + (y + h) * v) - tp);
    };
    g.fillStyle = INK;
    for (const rect of MOODS[mood]) put(...rect);
    const glints = GLINTS[mood];
    if (u > 9 && glints) {
      g.fillStyle = PAPER;
      for (const [x, y] of glints) put(x, y, 1, 1);
    }
  };
  const floor = (grown: number) => {
    const w = W * inOut(grown);
    if (w > 0) box([(W - w) / 2, Math.round(ground()), w, 3], sky.ground);
  };

  /* ── Layout ── */

  const FLOOR = 0.62;
  /** Where people stand. It rises on a phone, to fit the form under the card. */
  const ground = () =>
    H * lerp(FLOOR, tall ? 0.5 : FLOOR, inOut(seg(t, 14.25, 14.75)));
  const pad = () => clamp(W * 0.05, 18, 84);
  const cell = () => (W - 2 * pad()) / WORD_COLUMNS;
  const spot = (c: WordPixel): [number, number] => [
    W / 2 + (c.x - WORD_COLUMNS / 2) * cell(),
    H * 0.5 + (c.y - 5) * cell(),
  ];
  /** A day on the road, and the two sizes the grown-up boxes come in. */
  const daySize = () => (tall ? W / 6 : Math.min(W / 12, H / 6.6));
  const boxSize = () => Math.min(H * 0.34, W * 0.34);
  /** The card is 2.2 boxes tall above the ground, and stays clear of the header. */
  const cardBoxSize = () =>
    Math.min(H * 0.22, W * 0.29, (H * (tall ? 0.5 : FLOOR) - bar - 12) / 2.2);
  const closeUp = () => (1.3 * Math.max(W, H)) / 0.86;
  /** The camera height that puts the ground at this fraction of the screen. */
  const groundAt = (fraction: number, scale: number) =>
    (-(fraction - 0.5) * H) / scale;
  /** Zooms about a fixed point, so one shot glides into the next. */
  const between = (a: Camera, b: Camera, k: number): Camera => {
    const scale = a[2] * (b[2] / a[2]) ** k;
    const p =
      a[2] === b[2] ? k : (1 / scale - 1 / a[2]) / (1 / b[2] - 1 / a[2]);
    return [lerp(a[0], b[0], p), lerp(a[1], b[1], p), scale];
  };
  const opening = (at: number) =>
    between(
      [0.43, -0.43, closeUp()],
      [0.43, groundAt(0.56, daySize()), daySize()],
      inOut(seg(at, 0.3, 1.45))
    );

  /* ── Scene: the road of days, then the year folding up into you ── */

  function road() {
    const day = daySize();
    const walk = walker(t);
    const side = boxSize() / FOLD_SIZE;
    const far = Math.max(W / 110, 6);
    const middle = DAYS / 2;
    const walking: Camera = [
      walk.glide + 0.43 + (inOut(seg(t, 1.6, 2.3)) * W * 0.1) / day,
      groundAt(0.56, day),
      day,
    ];
    const rushing: Camera = [middle, groundAt(FLOOR, far), far];
    const folded: Camera = [middle, groundAt(FLOOR, side), side];
    let camera: Camera;
    if (t < 1.6) camera = opening(t);
    else if (t < 4.6) camera = walking;
    else if (t < 5.24)
      camera = between(walking, rushing, inOut(seg(t, 4.6, 5.2)));
    else camera = between(rushing, folded, inOut(seg(t, 5.3, 5.95)));
    const [cx, cy, s] = camera;
    const X = (x: number) => (x - cx) * s + W / 2;
    const Y = (y: number) => (y - cy) * s + H / 2;

    const count = seg(t, 2.05, 2.2) * (1 - seg(t, 4.6, 4.75));
    if (count > 0) {
      const days = streakAt(t);
      const size = Math.min(H * (tall ? 0.36 : 0.5), W * 0.62);
      const color = days ? mix(GREEN, sky.back, 0.66) : sky.noDays;
      const x = tall ? W / 2 : W * 0.64;
      const y = H * (tall ? 0.28 : 0.41);
      write(String(days), x, y, size, color, "center", count);
      write(
        days === 1 ? "day" : "days",
        x,
        y + size * 0.17,
        size * 0.16,
        color,
        "center",
        count
      );
    }

    const folding = t > 5.2;
    const fused = seg(t, 5.98, 6.16);
    const front = lerp(WALKED, DAYS - 1, inOut(seg(t, 4.62, 5.2)));
    const first = folding ? 0 : Math.max(0, Math.floor(cx - W / 2 / s) - 1);
    const end = folding
      ? DAYS - 1
      : Math.min(DAYS - 1, Math.ceil(cx + W / 2 / s) + 1);
    if (s < closeUp() * 0.9)
      for (let d = first; d <= end; d++) {
        let x = d;
        let y = 0.07;
        let size = 0.86;
        const landed = LANDED.get(d);
        let lit = d <= front && t > 4.6 ? 1 : 0;
        if (d <= WALKED)
          lit =
            landed === undefined ? 0 : d ? seg(t, landed, landed + 0.05) : 1;
        if (d === MISSED) lit = 0;
        if (folding) {
          const start = 5.24 + (d / DAYS) * 0.4;
          const f = inOut(seg(t, start, start + 0.32));
          const [col, row] = FOLD[d];
          x = lerp(d, middle - FOLD_SIZE / 2 + col, f);
          y = lerp(0.07, -row - 1, f) - hill(f) * (5 + row * 0.3);
          size = lerp(0.86, lerp(0.88, 1.03, fused), f);
        } else if (landed) {
          // The day gives a little under the landing.
          y += 0.13 * hill(seg(t, landed, landed + 0.09));
        }
        const square: Box = [X(x), Y(y), size * s, size * s];
        if (lit < 1) box(square, sky.emptyDay);
        g.globalAlpha = lit;
        if (lit) box(square, year[d]);
        g.globalAlpha = fused;
        if (fused) box(square, GREEN);
        g.globalAlpha = 1;
      }

    if (t > 5.95) {
      floor(seg(t, 5.95, 6.2));
      const u = (FOLD_SIZE * s) / FACE_GRID;
      g.globalAlpha = fused;
      face("open", X(middle), Y(-FOLD_SIZE) + 5.5 * u, u);
      g.globalAlpha = 1;
    }
    if (folding) return;

    // The walker, who is the whole screen when we're close enough.
    const rushed = t > 4.6;
    const size = 0.86 * s;
    const h = size * walk.squash;
    const w = size / walk.squash;
    const up = rushed ? 0.5 * Math.abs(Math.sin(front * 0.9)) : walk.y;
    const left = X((rushed ? front : walk.x) + 0.43) - w / 2;
    const top = Y(-up) - h;
    box([left, top, w, h], GREEN);
    if (size < 8) return;
    // Up close the face makes room for the headline.
    const near = inOut(seg(s / closeUp(), 0.16, 0.5));
    const eye = tall
      ? Math.min(W * 0.15, H * 0.062)
      : Math.min(W * 0.088, H * 0.12);
    const eyeY = tall ? bar + H * 0.095 : bar + (H - bar) * 0.205;
    const u = lerp(w / FACE_GRID, eye / 2, near);
    const v = lerp(h / FACE_GRID, eye / 2, near);
    // Above and beside the headline, but never off the edge of the pixel.
    const aside = Math.min((tall ? W * 0.1 : W * 0.28) * near, w / 2 - 4.5 * u);
    face(
      you.shown,
      left + w / 2 + Math.max(0, aside),
      Math.max(lerp(top + (h * 5.5) / FACE_GRID, eyeY, near), top + 3.5 * v),
      u,
      you.x,
      you.y,
      v
    );
    if (t > 3.44 && t < 3.68)
      for (let i = 0; i < 3; i++) {
        const f = seg(t, 3.44 + i * 0.05, 3.6 + i * 0.04);
        write(
          "z",
          left + w * (1.05 + i * 0.22 + f * 0.1),
          top - size * (0.05 + i * 0.28 + f * 0.15),
          size * (0.3 + i * 0.1),
          sky.text,
          "left",
          f && hill(f * 0.5) * (1 - seg(t, 3.64, 3.68))
        );
      }
  }

  /* ── Scene: the friend, the duel and the card ── */

  /** Where the two boxes stand: offsets from the middle in boxes, and squash. */
  function blocking() {
    const apart = tall ? 1.6 : 1.95;
    const at = { x: 0, y: 0, squash: 1 };
    const you = { ...at };
    const friend = { ...at };
    if (t < 8.1) {
      you.x = (-apart / 2) * inOut(seg(t, 6.35, 6.95));
      // The friend arrives in three heavy hops that shake the floor.
      const steps = seg(t, 6.4, 7) * 3;
      const step = Math.min(2, Math.floor(steps));
      const [along, up, squash] = hop(steps - step);
      const start = W / 2 / boxSize() + 0.8;
      friend.x = lerp(start, apart / 2, (step + along) / 3);
      friend.y = up * 0.34;
      friend.squash = squash;
      for (let i = 1; i <= 3; i++) {
        const thump = 6.4 + i * 0.2;
        you.y += 0.07 * hill(seg(t, thump - 0.04, thump + 0.05));
      }
      // Both lean back, then go shoulder to shoulder.
      const back = outCubic(seg(t, 7.62, 7.78));
      const go = seg(t, 7.78, 7.98) ** 3;
      if (back > 0) {
        you.x = lerp(you.x - 0.16 * back, -0.5, go);
        friend.x = lerp(friend.x + 0.16 * back, 0.5, go);
        you.squash = friend.squash =
          1 - 0.1 * back * (1 - go) + 0.08 * hill(seg(t, 7.98, 8.1));
      }
    } else {
      const part = inOut(seg(t, 14.4, 14.72));
      const near = inOut(seg(t, 15, 15.28));
      const together = inOut(seg(t, 15.46, 15.68));
      you.x = lerp(lerp(-0.5 - 0.27 * part, -0.27, near), -0.58, together);
      friend.x = lerp(
        0.5 + 0.27 * part + 0.1 * hill(seg(t, 15.28, 15.44)),
        0.58,
        together
      );
      const [, up1, squash1] = hop(seg(t, 14.52, 14.76));
      const [, up2, squash2] = hop(seg(t, 14.76, 14.94));
      you.y = up1 * 0.32 + up2 * 0.15;
      you.squash = squash1 * squash2;
      if (near > 0 && near < 1)
        you.y = 0.06 * Math.abs(Math.sin(near * Math.PI * 2));
    }
    return { you, friend, apart };
  }

  function halves(): [Box, Box] {
    const share = shareAt(t);
    const bout = boutAt(t);
    const straining =
      !reduced.matches &&
      t < DUEL_END &&
      bout.last &&
      !bout.pushed &&
      bout.strain > 0.6;
    const shiver = straining ? Math.sin(time * 46) * 1.6 : 0;
    if (tall) {
      const line = Math.round(bar + (H - bar) * (1 - share) + shiver);
      return [
        [0, line, W, H - line],
        [0, bar, W, line - bar],
      ];
    }
    const line = Math.round(W * share + shiver);
    return [
      [0, bar, line, H - bar],
      [line, bar, W - line, H - bar],
    ];
  }

  function duo(): [Box, Box] {
    const size = lerp(boxSize(), cardBoxSize(), inOut(seg(t, 14.25, 14.75)));
    const base = ground();
    const middle = W / 2;
    const at = blocking();
    const stand = ({ x, y, squash }: (typeof at)["you"]): Box => {
      const h = size * squash;
      const w = size / squash;
      return [middle + x * size - w / 2, base - y * size - h, w, h];
    };
    const yours = stand(at.you);
    const theirs = stand(at.friend);
    const full =
      inOut(seg(t, 8.04, DUEL_START)) *
      (1 - inOut(seg(t, DUEL_END + 0.05, DUEL_END + 0.5)));
    const [yourHalf, theirHalf] = halves();
    const blend = (a: Box, b: Box, k: number) =>
      a.map((v, i) => lerp(v, b[i], k)) as Box;
    const grow = (box: Box, half: Box, onTop: boolean) => {
      if (!tall) return blend(box, half, full);
      // On a phone the friend climbs on top first, then both fill their half.
      const x = lerp(box[0], middle - size / 2, inOut(seg(full, 0.18, 0.5)));
      const y = lerp(
        box[1],
        base - size * (onTop ? 2 : 1),
        outCubic(seg(full, 0, 0.3))
      );
      return blend([x, y, box[2], box[3]], half, inOut(seg(full, 0.46, 1)));
    };
    const a = grow(yours, yourHalf, false);
    const b = grow(theirs, theirHalf, true);
    if (t >= FINALE_START) return [a, b];
    if (full < 1) floor(1);

    card(size, middle, base);
    const scores = seg(t, 14.55, 14.75);
    [yours, theirs].forEach(([x, , w], who) =>
      write(
        String(FINAL_SCORE[who]),
        x + w / 2,
        base - size * 1.42,
        size * 0.72,
        who ? sky.theirScore : sky.yourScore,
        "center",
        scores
      )
    );

    const tags = seg(t, 7.02, 7.16) * (1 - seg(t, 7.6, 7.7));
    const room = Math.min(
      size * at.apart * 0.94,
      2 * (yours[0] + size / 2) - 16
    );
    [yours, theirs].forEach(([x, y], who) =>
      write(
        NAMES[who],
        x + size / 2,
        y - size * 0.1,
        Math.max(26, size * 0.15),
        sky.text,
        "center",
        tags,
        room
      )
    );

    const u = tall
      ? Math.min(W * 0.05, H * 0.026)
      : Math.min(H * 0.047, W * 0.032);
    const act = (person: Actor, now: Box, box0: Box, color: string) => {
      box(now, color);
      const filled = tall ? inOut(seg(full, 0.46, 1)) : full;
      // Squeezed faces go narrow, roomy ones spread out.
      const room = clamp(
        tall ? now[3] / ((H - bar) / 2) : now[2] / (W / 2),
        0.5,
        1.36
      );
      const pinch = 1 + (1 - room) * 0.33;
      const [fu, fv] = tall ? [u * pinch, u * room] : [u * room, u * pinch];
      const [x, y, w, h] = now;
      face(
        person.shown,
        lerp(x + w / 2, tall ? W * 0.27 : x + w / 2, filled),
        lerp(
          y + (h * 5.5) / FACE_GRID,
          tall ? y + h / 2 : bar + (H - bar) * 0.42,
          filled
        ),
        lerp(box0[2] / FACE_GRID, fu, filled),
        person.x,
        person.y,
        lerp(box0[3] / FACE_GRID, fv, filled)
      );
    };
    act(you, a, yours, GREEN);
    if (t > 6.38) act(friend, b, theirs, ORANGE);
    if (full > 0.999) scoreboard([yourHalf, theirHalf]);
    return [a, b];
  }

  /** The result card draws itself around the two of them. */
  function card(size: number, middle: number, base: number) {
    const drawn = inOut(seg(t, 15.55, 15.95));
    if (drawn <= 0) return;
    const w = size * 3.1;
    const h = size * 2.76;
    const left = middle - w / 2;
    const top = base - size * 2.2;
    const edge = 5;
    box([left, top, w * Math.min(1, drawn * 2), h], sky.card);
    let line = 2 * (w + h) * drawn;
    const sides: Array<[length: number, side: (n: number) => Box]> = [
      [w, (n) => [left, top, n, edge]],
      [h, (n) => [left + w - edge, top, edge, n]],
      [w, (n) => [left + w - n, top + h - edge, n, edge]],
      [h, (n) => [left, top + h - n, edge, n]],
    ];
    for (const [length, side] of sides) {
      if (line <= 0) break;
      box(side(Math.min(line, length)), sky.text);
      line -= length;
    }
    box([left + edge, Math.round(base), w - 2 * edge, 3], sky.ground);
    write(
      "/compare/you-vs-your-friend",
      middle,
      base + size * 0.33,
      Math.min(size * 0.17, 34),
      sky.text,
      "center",
      seg(drawn, 0.7, 1),
      size * 2.8
    );
  }

  /** Rounds, numbers and wins, printed straight on the two colours. */
  function scoreboard(sides: [Box, Box]) {
    const { i, r, count, give, last } = boutAt(t);
    const bout = BOUTS[i];
    const leaving = seg(t, DUEL_END - 0.06, DUEL_END);
    const shown = seg(r, 0, 0.09) * (1 - (last ? leaving : seg(r, 0.92, 1)));
    const slide =
      (1 - outCubic(seg(r, 0, 0.12))) * 26 - seg(r, 0.9, 1) ** 3 * 26;
    const size = tall ? Math.min(W * 0.098, 44) : Math.min(H * 0.105, W * 0.06);
    write(
      bout.name,
      W / 2,
      tall ? sides[0][1] + size * 0.3 : bar + size * 1.25 + slide,
      size,
      INK,
      "center",
      shown
    );
    bout.values.forEach((value, who) => {
      const [x, y, w, h] = sides[who];
      const big = tall
        ? Math.min(W * 0.22, H * 0.11)
        : Math.min(H * 0.23, W * 0.125);
      const text =
        Math.round(value * outCubic(count)).toLocaleString("en-US") + bout.unit;
      write(
        text,
        tall ? W * 0.73 : x + w / 2,
        tall ? y + h / 2 + big * 0.28 : H - (H - bar) * 0.13 + slide,
        big,
        INK,
        "center",
        shown * (bout.winner === who ? 1 : 1 - give * 0.66)
      );
    });

    const wins = [0, 0];
    BOUTS.forEach(({ winner }, n) => {
      if (n < i || (n === i && give > 0.5)) wins[winner]++;
    });
    const present = seg(t, DUEL_START, DUEL_START + 0.06) * (1 - leaving);
    const text = tall ? 26 : 40;
    const pip = text / 2;
    const room = tall ? W * 0.5 : W * 0.22;
    NAMES.forEach((name, who) => {
      const right = !tall && who === 1;
      const x = right ? W - pad() : pad();
      const y = tall ? (who ? bar + 34 : H - 22) : H - 30;
      const past = Math.min(room, widthOf(name, text)) + 18;
      const align = right ? "right" : "left";
      write(name, x, y, text, INK, align, present, room);
      g.globalAlpha = present;
      for (let n = 0; n < wins[who]; n++) {
        const step = past + n * (pip + 6);
        box([right ? x - step - pip : x + step, y - pip - 2, pip, pip], INK);
      }
      g.globalAlpha = 1;
    });
  }

  /* ── Scene: everyone drops into the word ── */

  function everyone() {
    const size = cell();
    const wave = waved ? (time - waved) * 42 - 8 : -99;
    const lifted = (x: number) =>
      Math.exp(-(((x - wave) / 3) ** 2)) * size * 0.8;
    const towards = (at: number, eye: number) =>
      clamp((eye - at) / (size * 3), -1, 1);
    const [yours, theirs] = duo();
    floor(1 - seg(t, FINALE_START, 16.8));
    for (const c of CAST) {
      if (c === YOUR_PLACE || c === FRIENDS_PLACE) continue;
      const f = seg(t, c.at, c.at + 0.5);
      if (!f) continue;
      const [x, home] = spot(c);
      const y = lerp(-size * 2, home, outCubic(f)) - lifted(c.x);
      box([x, y, size + 0.4, size + 0.4], c.color);
      if (size < 9) continue;
      const asleep = f < 1 || (!reduced.matches && hash(c.n, tick >> 1) < 0.03);
      face(
        asleep ? "shut" : Math.abs(c.x - wave) < 3 ? "joy" : c.mood,
        x + size / 2,
        y + (size * 5.5) / FACE_GRID,
        size / FACE_GRID,
        towards(x, look[0]),
        towards(y, look[1])
      );
    }
    const pair: Array<[(typeof CAST)[number], Box, Actor, number]> = [
      [YOUR_PLACE, yours, you, 0.05],
      [FRIENDS_PLACE, theirs, friend, 0.3],
    ];
    pair.forEach(([place, start, person, arc], i) => {
      const f = inOut(seg(t, 16.5 + i * 0.06, 17.15 + i * 0.06));
      const [x, y] = spot(place);
      const s = lerp(start[2], size + 0.4, f);
      const left = lerp(start[0], x, f);
      const top = lerp(start[1], y, f) - hill(f) * H * arc - lifted(place.x);
      box([left, top, s, s], place.color);
      if (s < 9) return;
      const eyes = top + (s * 5.5) / FACE_GRID;
      face(person.shown, left + s / 2, eyes, s / FACE_GRID, person.x, person.y);
    });

    // Point at anyone and they step forward.
    if (!pointer || t < 18.1) return;
    const col = Math.floor((pointer[0] - W / 2) / size + WORD_COLUMNS / 2);
    const row = Math.floor((pointer[1] - H * 0.5) / size + 5);
    const c = CAST.find((c) => c.x === col && c.y === row);
    if (!c) return;
    const u = Math.round(clamp(W / 130, 6, 11));
    const big = u * FACE_GRID;
    const [x, y] = spot(c);
    const left = Math.round(x + size / 2 - big / 2);
    const top = Math.round(y + size / 2 - big / 2);
    box([left - u, top - u, big + 2 * u, big + 2 * u], sky.back);
    box([left, top, big, big], c.color);
    const mood = (["happy", "proud", "joy"] as const)[c.n % 3];
    face(mood, left + big / 2, top + 5.5 * u, u);
  }

  /* ── The page's own words ── */

  const written = new WeakMap<HTMLElement, string>();
  /** The rest of the line keeps its place, so nothing re-wraps as it's typed. */
  const type = (element: HTMLElement, line: string, letters: number) => {
    const key = line + letters;
    if (written.get(element) === key) return;
    written.set(element, key);
    const rest = document.createElement("span");
    rest.textContent = line.slice(letters);
    element.replaceChildren(line.slice(0, letters), rest);
  };
  const fade = (element: HTMLElement | undefined, shown: number) => {
    if (!element) return;
    element.style.opacity = String(shown);
    element.style.visibility = shown > 0.05 ? "visible" : "hidden";
  };

  function words() {
    if (hero) {
      const [, cy, s] = opening(t);
      const k = s / closeUp();
      const drop = (-0.43 - cy) * s - (bar / 2) * (1 - k);
      hero.style.transform = t > 0.3 ? `translateY(${drop}px) scale(${k})` : "";
      fade(hero, seg(k, 0.42, 0.8));
      hero.inert = k < 0.9;
    }
    if (subtitle) {
      const line = SUBTITLES.find(([a, b]) => t >= a && t < b);
      if (line) {
        const [a, b, text] = line;
        const spoken = reduced.matches
          ? 1
          : seg(t, a, a + Math.min(0.3, (b - a) * 0.5)) *
            (1 - seg(t, b - 0.07, b));
        type(subtitle, text, Math.round(text.length * spoken));
      } else type(subtitle, "", 0);
      // On a phone the last line stands above the form.
      const lift = tall && duel && t > 15.5 ? duel.offsetHeight + 18 : 0;
      subtitle.style.translate = lift ? `0 -${lift}px` : "";
    }
    fade(duel, seg(t, 15.75, 15.9));
    if (title) {
      const line = "Everyone makes";
      const letters = seg(t, 17.6, 17.95);
      type(title, line, Math.round(line.length * letters));
    }
    fade(ending, seg(t, 18, 18.25));
  }

  /* ── Acting ── */

  function act(person: Actor, [mood, x, y]: Pose, dt: number) {
    const still = reduced.matches;
    if (mood !== person.mood) {
      person.mood = mood;
      if (!still) person.shutUntil = time + 0.09;
    }
    if (time > person.nextBlink) {
      person.nextBlink = time + 2 + Math.random() * 3.5;
      if (!still && GLINTS[mood]) person.shutUntil = time + 0.12;
    }
    const k = still ? 1 : 1 - Math.exp(-dt * 11);
    person.moving = Math.abs(x - person.x) + Math.abs(y - person.y) > 0.01;
    person.x += (x - person.x) * k;
    person.y += (y - person.y) * k;
    const shown = time < person.shutUntil ? "shut" : mood;
    if (shown !== person.shown) {
      person.shown = shown;
      person.moving = true;
    }
  }

  const typingIn = () => {
    const field = document.activeElement;
    return field instanceof HTMLInputElement && hero?.contains(field)
      ? field
      : null;
  };

  /** The first pixel wakes up, watches you, gets bored and dozes off. */
  function firstPixel(): Pose {
    if (reduced.matches) return ["open", 0, 0];
    const age = time - born;
    if (age < 0.6) return ["shut", 0, 0];
    if (age < 0.85) return ["half", 0, 0];
    if (time < cheerUntil) return ["proud", 0, 0];
    if (time < pokedUntil) return ["squint", 0, 0];
    const idle = typingIn() ? 0 : time - seen;
    if (idle > 11) return ["shut", 0, 0];
    if (idle > 7) return ["half", 0, 0.4];
    return [
      "open",
      clamp((look[0] - W * (tall ? 0.6 : 0.78)) / (W * 0.4), -1, 1),
      clamp((look[1] - H * 0.28) / (H * 0.4), -1, 1) * 0.8,
    ];
  }

  /* ── The loop ── */

  const reach = () => track.offsetHeight - innerHeight;
  const scrolled = () =>
    lerp(from, to, clamp(-track.getBoundingClientRect().top / reach()));
  const scrollTo = (top: number) =>
    window.scrollTo({ top, behavior: "instant" });

  function measure() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    tall = H > W;
    bar =
      document.querySelector<HTMLElement>(".site-navbar")?.offsetHeight ?? 0;
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    title?.parentElement?.style.setProperty(
      "bottom",
      `${H * 0.5 + 5 * cell() + 18}px`
    );
    ending?.style.setProperty("top", `${H * 0.5 + 5 * cell() + 34}px`);
    // A canvas that was just sized is black: not for one frame by day.
    draw();
  }

  function step(now: number) {
    frame = requestAnimationFrame(step);
    const dt = clamp((now - last) / 1000, 0.001, 0.1);
    last = now;
    time = now / 1000;
    let goal = scrolled();
    if (!started) {
      started = true;
      born = seen = time;
      t = goal;
    }
    if (playing) {
      // Never faster than the picture, which eases after the scrollbar.
      if (Math.abs(goal - t) < 0.3) {
        const speed = t > DUEL_START && t < DUEL_END ? 0.4 : 0.54;
        playhead += (dt * speed * reach()) / (to - from);
        scrollTo(playhead);
      }
      if (goal >= to) playing = false;
    }
    goal = scrolled();
    if (reduced.matches) {
      const pose = STILLS.findLast((s) => s <= goal + 0.15) ?? from;
      const at = clamp(pose, from, to);
      if (at !== t) stale = true;
      t = at;
    } else if (Math.abs(goal - t) > 0.0005) {
      const move = (goal - t) * (1 - Math.exp(-dt * 9));
      t += clamp(move, -dt * 9, dt * 9);
      stale = true;
    }

    const field = typingIn();
    let target = pointer ?? [W * 0.3, H * 0.6];
    if (field) {
      const r = field.getBoundingClientRect();
      const caret = Math.min(r.width, 20 + field.value.length * 9);
      target = [r.left + caret, r.bottom];
    }
    const k = 1 - Math.exp(-dt * 9);
    look[0] += (target[0] - look[0]) * k;
    look[1] += (target[1] - look[1]) * k;

    const [yours, theirs] = posesAt(t, tall);
    act(you, t < 0.3 ? firstPixel() : yours, dt);
    act(friend, theirs, dt);
    // One wave through the letters when the last one has landed.
    if (t > 18.2 && !waved && !reduced.matches) waved = time;
    if (t < 17.5) waved = 0;
    if (now - beat > 125) {
      beat = now;
      tick++;
      if (t > FINALE_START && !reduced.matches) stale = true;
    }
    const lively =
      you.moving ||
      friend.moving ||
      (waved > 0 && time - waved < 2.4) ||
      (t < DUEL_END && t > DUEL_START && boutAt(t).last);
    if (!stale && !lively) return;
    draw();
  }

  function draw() {
    stale = false;
    box([0, 0, W, H], sky.back);
    if (t < 6.2) road();
    else if (t < FINALE_START) duo();
    else everyone();
    words();
  }

  /* ── Wiring ── */

  const gone = new AbortController();
  const { signal } = gone;
  const stop = () => {
    playing = false;
  };
  const redraw = () => {
    stale = true;
  };
  const unsubscribe = subscribeTheme(() => {
    sky = SKIES[getTheme()];
    year = yearOn(sky.back);
    // Now, not next frame: the switch photographs the new look right away.
    draw();
  });
  const play = () => {
    if (reduced.matches) return;
    playing = true;
    playhead = scrollY;
  };
  addEventListener(
    "pointermove",
    (e) => {
      seen = time;
      if (e.pointerType === "touch") return;
      pointer = [e.clientX, e.clientY - view.getBoundingClientRect().top];
      if (t < 0.3 || t > 18) stale = true;
    },
    { signal, passive: true }
  );
  document.documentElement.addEventListener(
    "pointerleave",
    () => {
      pointer = null;
      stale = true;
    },
    { signal }
  );
  view.addEventListener(
    "pointerdown",
    (e) => {
      if ((e.target as Element).closest("a, button, input")) return;
      stop();
      if (t < 0.3) pokedUntil = time + 0.45;
    },
    { signal }
  );
  for (const type of ["wheel", "touchmove"])
    addEventListener(type, stop, { signal, passive: true });
  addEventListener(
    "keydown",
    (e) => {
      if (/^(Arrow|Page|Home|End|Escape| )/.test(e.key)) stop();
    },
    { signal }
  );
  addEventListener(
    "scroll",
    () => {
      seen = time;
      stale = true;
    },
    { signal, passive: true }
  );
  reduced.addEventListener("change", redraw, { signal });

  const resized = new ResizeObserver(measure);
  resized.observe(canvas);
  // Off screen the film costs nothing.
  const onScreen = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    // Pick up where the page is now, not where the visitor left.
    if (started) t = scrolled();
    stale = true;
    last = performance.now();
    frame = requestAnimationFrame(step);
  });
  onScreen.observe(track);
  void loadFonts("40px", font).then(draw);

  t = scrolled();
  measure();
  look[0] = W * 0.3;
  look[1] = H * 0.6;

  return {
    play,
    cheer() {
      cheerUntil = time + 2.4;
      seen = time;
      stale = true;
    },
    dispose() {
      gone.abort();
      unsubscribe();
      cancelAnimationFrame(frame);
      resized.disconnect();
      onScreen.disconnect();
    },
  };
}
