import type { Theme } from "./theme";

const DURATION = 1100;
/** How many cells deep the lit edge of the wave is. */
const EDGE = 4;
const COLORS: Record<Theme, string[]> = {
  light: ["#ffbe2e", "#ffffff", "#ff7a2b", "#22d8ff", "#ffe08a", "#2fdc6c"],
  dark: ["#b061ff", "#4b86ff", "#22d8ff", "#ff4f6d", "#1b2f9e", "#2fdc6c"],
};

/** The same number from 0 to 1 for the same cell, every time. */
const noise = (a: number, b: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

let running = false;

/**
 * Changes the theme with a wave of lit blocks that runs over the page from
 * (x, y) and leaves the new look behind it. `change` does the actual switch.
 */
export function reveal(
  to: Theme,
  x: number,
  y: number,
  change: () => void
): void {
  if (running || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return change();
  running = true;

  const width = innerWidth;
  const height = innerHeight;
  const cell = Math.max(30, Math.round(Math.min(width, height) / 18));
  const cx = Math.floor(x / cell);
  const cy = Math.floor(y / cell);
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const reach =
    Math.hypot(Math.max(cx, columns - cx), Math.max(cy, rows - cy)) + EDGE + 2;
  // Slow off the button, then faster and faster.
  const radiusAt = (t: number) => reach * t ** 1.7;

  /** Everything the wave has passed, with block-stepped edges. */
  const passed = (radius: number) => {
    const right: string[] = [];
    const left: string[] = [];
    for (let row = -1; row <= rows; row++) {
      const dy = row - cy;
      const half =
        Math.abs(dy) < radius ? Math.sqrt(radius ** 2 - dy ** 2) : -1;
      const top = row * cell;
      const bottom = top + cell;
      const a = half < 0 ? x : (cx - Math.floor(half)) * cell;
      const b = half < 0 ? x : (cx + 1 + Math.floor(half)) * cell;
      right.push(`${b}px ${top}px`, `${b}px ${bottom}px`);
      left.unshift(`${a}px ${bottom}px`, `${a}px ${top}px`);
    }
    return `polygon(${[...right, ...left].join()})`;
  };

  const canvas = document.createElement("canvas");
  canvas.className = "theme-wave";
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute("aria-hidden", "true");
  const pen = canvas.getContext("2d");
  document.body.append(canvas);

  /** The edge itself: blocks light up, grow, and shrink away behind it. */
  const drawEdge = (radius: number) => {
    if (!pen) return;
    pen.clearRect(0, 0, width, height);
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const chance = noise(column, row);
        const ahead =
          Math.hypot(column - cx, row - cy) - radius + (chance - 0.5) * 2.4;
        const size = 1 - Math.abs(ahead) / (EDGE / 2);
        if (size <= 0) continue;
        // Full blocks along the very edge, so no seam shows.
        const side = cell * Math.min(1, size * 1.8);
        const gap = (cell - side) / 2;
        pen.fillStyle =
          COLORS[to][Math.floor(noise(row, column) * COLORS[to].length)];
        pen.fillRect(column * cell + gap, row * cell + gap, side, side);
      }
  };

  /** Runs the edge along with the reveal, or by itself where there is none. */
  const start = (revealing?: Animation) => {
    const began = performance.now();
    const step = () => {
      const time = revealing?.currentTime ?? performance.now() - began;
      const t = Number(time) / DURATION;
      drawEdge(radiusAt(Math.min(t, 1)));
      if (t < 1) requestAnimationFrame(step);
      else {
        canvas.remove();
        running = false;
      }
    };
    step();
  };

  if (!document.startViewTransition) {
    change();
    return start();
  }
  const transition = document.startViewTransition(change);
  transition.ready.then(
    () => {
      const frames = 44;
      const revealing = document.documentElement.animate(
        {
          clipPath: Array.from({ length: frames + 1 }, (_, i) =>
            passed(radiusAt(i / frames))
          ),
          easing: "steps(1, end)",
        },
        {
          duration: DURATION,
          fill: "both",
          pseudoElement: "::view-transition-new(root)",
        }
      );
      start(revealing);
    },
    // Skipped by the browser, in a hidden tab for example. It did switch.
    () => {
      canvas.remove();
      running = false;
    }
  );
}
