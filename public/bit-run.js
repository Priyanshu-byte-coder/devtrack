/*
 * <bit-run>: Bit runs and jumps through a little side-scrolling level. The
 * site's loading screen, and the picture on the 404, error and offline pages.
 *
 * It plays itself until someone taps or presses space to jump. One plain file
 * with no imports, on purpose: loading screens show before React runs, and
 * offline.html has to work with nothing but the service worker's cache. Used
 * by src/components/run/Run.tsx and public/offline.html.
 *
 *   <bit-run scene="edge">whatever goes under the level</bit-run>
 *
 * scene: run (default), edge (the level ends) or bump (Bit hits a red block).
 */
(() => {
  if (customElements.get("bit-run")) return;

  // ── Pixel art ────────────────────────────────────────────────────────────
  // The mascot, as in src/components/buddy/sprites.ts.
  const COLORS = {
    K: "#141a2e",
    G: "#22c55e",
    g: "#15803d",
    S: "#f6c79f",
    s: "#d99a6c",
    B: "#3b82f6",
    b: "#1d4ed8",
    Y: "#facc15",
    P: "#475a78",
    F: "#e2e8f0",
  };
  const HEAD =
    "...KKKKK..../..KGGGGGK.../.KGGGGGGGK../.KggggKKKKKK/.KSSSSSSSK..";
  const OPEN = "/.KSKSSSKSK../.KSSSSSSSK..";
  const SHUT = "/.KSSSSSSSK../.KSSSSSSSK..";
  const CALM = "/..KSSsSSK...";
  const WOW = "/..KSKKKSK...";
  const TORSO = "/..KBBBBBK.../.KBBBYBBbK../KSBBBYBBbSK./KKBBBBBBbKK.";
  const ARMS_UP = "/S.KBBBBBK.S./KKBBBYBBbKK./.KBBBYBBbK../.KBBBBBBbK..";
  const STAND = "/.KPPPKPPPK../.KPPK.KPPK../.KFFK.KFFK../.KKKK.KKKK..";
  const STRIDE = "/.KPPPPPPK.../KPPK..KPPK../KFFK...KFFK./KKK.....KKK.";
  const PASS = "/..KPPPPK..../..KPPPK...../..KFFFFK..../..KKKKKK....";
  const BIT = {
    idle: HEAD + OPEN + CALM + TORSO + STAND,
    blink: HEAD + SHUT + CALM + TORSO + STAND,
    runA: HEAD + OPEN + CALM + TORSO + STRIDE,
    runB: HEAD + OPEN + CALM + TORSO + PASS,
    jump: HEAD + OPEN + WOW + ARMS_UP + STRIDE,
  };
  const PLUS = "..##../..##../######/######/..##../..##..";
  const BANG = "..##../..##../..##../..##../....../..##..";

  // What is lit stays the same by day; what the dark hid gets a colour.
  const NIGHT = {
    grass: "#2fdc6c",
    earth: "#0d3d20",
    joint: "#061a0d",
    loose: "#15703a",
    used: "#463007",
    usedEdge: "#241906",
    cubeEdge: "#0a3543",
  };
  const DAY = {
    grass: "#2fdc6c",
    earth: "#1c9a4b",
    joint: "#0f6b33",
    loose: "#1c9a4b",
    used: "#c79a55",
    usedEdge: "#8f6830",
    cubeEdge: "#0b7f9e",
  };
  const SKY = ["#55b8f7", "#6dc4f9", "#86d0fb", "#9fdbfc", "#b7e6fd"];
  const CLOUDS = [
    "....####......../..########..../.##########.###/################",
    "...###...../.#######.../##########.",
  ];

  // ── The level ────────────────────────────────────────────────────────────
  // All in the level's own pixels; one of them is 3 or 4 on the screen.
  const HEIGHT = 72;
  const GROUND = 56; // y of the ground's top
  const SPEED = 62; // a second
  const RISE = 27; // how high a jump goes
  const AIR = 0.64; // seconds a jump takes
  const GRAVITY = (8 * RISE) / AIR ** 2;
  const LEAP = (GRAVITY * AIR) / 2;
  const REACH = (SPEED * AIR) / 2; // from take-off to the top of a jump
  const BLOCK = 12;
  const BLOCK_AT = 37; // height of a floating block's underside
  const FEET = [3, 9]; // the part of Bit's 12 pixels that stands on things

  /** What comes after what, over and over: kind, and width or height. */
  const LEVEL = [
    ["block"],
    ["pipe", 13],
    ["block"],
    ["gap", 18],
    ["steps", 2],
    ["block"],
    ["pipe", 17],
    ["gap", 22],
  ];
  const STEP = 68;
  const PIPE = 16;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const STYLE = `
    :host { cursor: default; }
    .level { position: relative; }
    canvas { display: block; image-rendering: pixelated; }
    .got {
      position: absolute; top: 0; right: 0;
      font: 400 32px/1 "Jersey 10", system-ui, sans-serif; color: #2fdc6c;
    }
    .level[data-day] canvas {
      clip-path: polygon(
        0 12px, 12px 12px, 12px 0,
        calc(100% - 12px) 0, calc(100% - 12px) 12px, 100% 12px,
        100% calc(100% - 12px), calc(100% - 12px) calc(100% - 12px),
        calc(100% - 12px) 100%,
        12px 100%, 12px calc(100% - 12px), 0 calc(100% - 12px)
      );
    }
    .level[data-day] .got { top: 14px; right: 20px; color: #0a0f22; }
  `;

  class BitRun extends HTMLElement {
    connectedCallback() {
      if (!this.shadowRoot) {
        const root = this.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        style.textContent = STYLE;
        const level = (this.level = document.createElement("div"));
        level.className = "level";
        level.setAttribute("aria-hidden", "true");
        this.canvas = document.createElement("canvas");
        this.got = document.createElement("span");
        this.got.className = "got";
        level.append(this.canvas, this.got);
        root.append(style, level, document.createElement("slot"));
        this.ctx = this.canvas.getContext("2d");
      }
      this.scene = this.getAttribute("scene") || "run";
      this.x = 0; // how far the level has scrolled
      this.y = 0; // Bit's feet above the ground
      this.vy = 0;
      this.time = 0;
      this.last = 0;
      this.playedAt = -Infinity;
      this.hurtUntil = 0;
      this.count = 0;
      this.hits = new Map(); // blocks already hit: number → when

      this.stop = new AbortController();
      const { signal } = this.stop;
      this.addEventListener("pointerdown", (e) => this.press(e), { signal });
      addEventListener("keydown", (e) => this.key(e), { signal });
      this.sizes = new ResizeObserver(() => this.fit());
      this.sizes.observe(this);
      reduced.addEventListener("change", () => this.start(), { signal });
      // Without movement nothing else would redraw it.
      this.themes = new MutationObserver(() => this.draw());
      this.themes.observe(document.documentElement, {
        attributeFilter: ["data-theme"],
      });
      this.fit();
      this.start();
    }

    disconnectedCallback() {
      cancelAnimationFrame(this.frame);
      this.stop?.abort();
      this.sizes?.disconnect();
      this.themes?.disconnect();
    }

    start() {
      cancelAnimationFrame(this.frame);
      this.last = 0;
      if (reduced.matches) return this.draw();
      const tick = (now) => {
        // Slow frames slow the level down instead of skipping over jumps.
        const dt = this.last ? Math.min((now - this.last) / 1000, 0.04) : 0;
        this.last = now;
        this.move(dt);
        this.draw();
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }

    fit() {
      const css = getComputedStyle(this);
      const room =
        this.clientWidth -
        parseFloat(css.paddingLeft) -
        parseFloat(css.paddingRight);
      if (!(room > 0)) return;
      const scale = room >= 640 ? 4 : 3;
      this.width = Math.min(160, Math.floor(room / scale));
      this.at = Math.round(this.width * 0.3); // where Bit runs
      this.canvas.width = this.width;
      this.canvas.height = HEIGHT;
      this.canvas.style.width = `${this.width * scale}px`;
      this.canvas.style.height = `${HEIGHT * scale}px`;
      this.draw();
    }

    // ── Playing ────────────────────────────────────────────────────────────
    press(event) {
      const target = event.target;
      if (target instanceof Element && target.closest("a,button,input,form"))
        return;
      this.play();
    }

    key(event) {
      if (event.code !== "Space" && event.code !== "ArrowUp") return;
      if (event.target !== document.body || this.scene !== "run") return;
      event.preventDefault();
      if (!event.repeat) this.play();
    }

    play() {
      if (this.scene !== "run" || reduced.matches) return;
      this.playedAt = this.time;
      this.jump();
    }

    jump() {
      if (!this.grounded) return;
      this.vy = LEAP;
      this.grounded = false;
    }

    /** The things in the level between two places, nearest first. */
    *things(from, to) {
      const first = Math.max(0, Math.floor((from - STEP) / STEP) - 1);
      for (let n = first; n * STEP + STEP <= to + STEP; n++) {
        const [kind, size] = LEVEL[n % LEVEL.length];
        yield { n, kind, size, mid: (n + 1) * STEP + 20 };
      }
    }

    /** How high the floor is under Bit's feet; far down over a gap. */
    floor(left, right) {
      let floor = 0;
      for (const { kind, size, mid } of this.things(left - 40, right + 40)) {
        const over = (half) => right > mid - half && left < mid + half;
        if (kind === "pipe" && over(PIPE / 2)) floor = size;
        if (kind === "steps")
          for (let i = 0; i < size; i++)
            if (over((size - i) * 4)) floor = (i + 1) * 8;
        // Over a gap only once both feet are.
        if (kind === "gap" && left >= mid - size / 2 && right <= mid + size / 2)
          floor = -99;
      }
      return floor;
    }

    move(dt) {
      this.time += dt;
      if (this.scene === "edge") return;
      if (this.scene === "bump") return this.bump(dt);

      this.x += SPEED * dt;
      const here = this.x + this.at;
      const mid = here + 6;
      const playing = this.time - this.playedAt < 4;

      if (!playing && this.grounded)
        for (const thing of this.things(mid, mid + 60)) {
          // Take off so that the top of the jump is over (or under) it.
          const off = thing.mid - REACH;
          if (mid >= off && mid < off + 8) this.jump();
        }

      const was = this.y;
      this.fall(dt, this.floor(here + FEET[0], here + FEET[1]));

      for (const { n, kind, mid: at } of this.things(mid - 30, mid + 30))
        if (
          kind === "block" &&
          !this.hits.has(n) &&
          Math.abs(at - mid) < BLOCK / 2 + 3 &&
          was + 16 <= BLOCK_AT + 2 &&
          this.y + 16 >= BLOCK_AT
        ) {
          this.y = BLOCK_AT - 16;
          this.vy = 0;
          this.hits.set(n, this.time);
          this.count++;
        }
      for (const n of this.hits.keys())
        if ((n + 2) * STEP < this.x - 40) this.hits.delete(n);

      const got = playing || this.got.textContent ? `+${this.count}` : "";
      if (this.got.textContent !== got) this.got.textContent = got;
    }

    fall(dt, floor) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      this.grounded = false;
      if (this.y > floor) return;
      // Into the side of something, or down a gap: a stumble, never the end.
      if (floor > 0 && this.y < floor - 5) {
        if (this.time > this.hurtUntil) this.hurt();
        if (this.y > 0) return;
        floor = 0;
      } else if (floor < 0) {
        if (this.y > -24) return;
        this.hurt();
        this.y = 44;
        this.vy = 0;
        return;
      }
      this.y = floor;
      this.vy = 0;
      this.grounded = true;
    }

    hurt() {
      this.hurtUntil = this.time + 1.2;
      this.count = 0;
    }

    /** Standing under one red block, trying it again and again. */
    bump(dt) {
      if (this.grounded && this.time % 1.7 < 0.05) this.jump();
      this.fall(dt, 0);
      if (this.y + 16 >= BLOCK_AT) {
        this.y = BLOCK_AT - 16;
        this.vy = 0;
        this.hits.set(0, this.time);
      }
    }

    // ── Drawing ────────────────────────────────────────────────────────────
    rect(color, x, y, w, h) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
    }

    art(rows, x, y, colors) {
      rows.split("/").forEach((row, dy) => {
        for (let i = 0; i < row.length; i++)
          if (row[i] !== ".") this.rect(colors[row[i]], x + i, y + dy, 1, 1);
      });
    }

    block(x, lift, color, dark, sign) {
      const y = GROUND - BLOCK_AT - BLOCK - lift;
      this.rect(color, x, y, BLOCK, BLOCK);
      this.rect(dark, x, y + BLOCK - 2, BLOCK, 2);
      this.rect(dark, x + BLOCK - 2, y, 2, BLOCK);
      this.art(sign, x + 2, y + 2, { "#": "#05070f" });
    }

    /** How far a block that was just hit is pushed up. */
    lift(n) {
      const since = this.time - (this.hits.get(n) ?? -1);
      return since < 0.2
        ? Math.round(4 * Math.sin((since / 0.2) * Math.PI))
        : 0;
    }

    bricks(from, to) {
      const w = to - from;
      if (w <= 0) return;
      this.rect(this.look.earth, from, GROUND, w, HEIGHT - GROUND);
      this.rect(this.look.grass, from, GROUND, w, 3);
      // Joints, in the level's own places so they scroll with it.
      this.rect(this.look.joint, from, GROUND + 9, w, 1);
      for (let row = 0; row < 2; row++) {
        const top = GROUND + (row ? 10 : 3);
        const shift = (Math.round(this.x) + row * 6) % 12;
        for (let x = -shift; x < to; x += 12)
          if (x >= from) this.rect(this.look.joint, x, top, 1, 6);
      }
    }

    pipe(x, h) {
      const top = GROUND - h;
      this.rect("#7f40cc", x + 2, top, PIPE - 4, h);
      this.rect("#c99bff", x + 4, top, 2, h);
      this.rect("#51289a", x + PIPE - 5, top, 3, h);
      this.rect("#b061ff", x, top, PIPE, 5);
      this.rect("#e3ccff", x + 2, top, 2, 5);
      this.rect("#51289a", x, top + 5, PIPE, 1);
    }

    cube(x, y) {
      this.rect("#17a0c2", x, y, 8, 8);
      this.rect("#22d8ff", x, y, 7, 7);
      this.rect(this.look.cubeEdge, x + 7, y, 1, 8);
      this.rect(this.look.cubeEdge, x, y + 7, 8, 1);
    }

    draw() {
      if (!this.width) return;
      const day = document.documentElement.dataset.theme === "light";
      this.look = day ? DAY : NIGHT;
      this.level.toggleAttribute("data-day", day);
      this.ctx.clearRect(0, 0, this.width, HEIGHT);
      if (day) this.drawSky();
      if (this.scene === "edge") this.drawEdge();
      else if (this.scene === "bump") this.drawBump();
      else this.drawRun();
    }

    /** Behind the level by day: sun, clouds and hills, the further the slower. */
    drawSky() {
      SKY.forEach((color, i) => this.rect(color, 0, i * 12, this.width, 24));

      const sun = Math.round(this.width * 0.68);
      this.rect("#ffe9a8", sun - 2, 8, 18, 10);
      this.rect("#ffe9a8", sun + 2, 4, 10, 18);
      this.rect("#ffbe2e", sun, 8, 14, 10);
      this.rect("#ffbe2e", sun + 2, 6, 10, 14);

      // They also drift on their own, where the level stands still.
      const wind = this.x * 0.2 + this.time * 2;
      const round = this.width + 40;
      [
        [0, 0.12, 9],
        [1, 0.5, 20],
        [0, 0.88, 26],
      ].forEach(([shape, at, y]) => {
        const x = ((((at * round - wind) % round) + round) % round) - 20;
        this.art(CLOUDS[shape], x, y + 2, { "#": "#d3ecfe" });
        this.art(CLOUDS[shape], x, y, { "#": "#ffffff" });
      });

      const far = Math.round(this.x * 0.4);
      for (let n = Math.floor(far / 6); n * 6 - far < this.width; n++) {
        const h =
          3 * Math.round(3 + 2 * Math.sin(n * 0.42) + Math.sin(n * 0.9));
        this.rect("#7fd9a8", n * 6 - far, GROUND - h, 6, h);
        this.rect("#a6ecc4", n * 6 - far, GROUND - h, 6, 2);
      }
    }

    drawRun() {
      const left = Math.round(this.x);
      const seen = [...this.things(left - 30, left + this.width + 30)];

      let from = 0;
      for (const { kind, size, mid } of seen)
        if (kind === "gap") {
          this.bricks(from, Math.min(mid - size / 2 - left, this.width));
          from = Math.max(0, mid + size / 2 - left);
        }
      this.bricks(from, this.width);

      for (const { n, kind, size, mid } of seen) {
        const x = mid - left;
        if (kind === "pipe") this.pipe(x - PIPE / 2, size);
        if (kind === "steps")
          for (let i = 0; i < size; i++)
            for (let c = 0; c < size - i; c++)
              this.cube(x - (size - i) * 4 + c * 8, GROUND - (i + 1) * 8);
        if (kind === "block") {
          const hit = this.hits.get(n);
          if (hit === undefined)
            this.block(x - 6, 0, "#ffbe2e", "#80570c", PLUS);
          else {
            this.block(
              x - 6,
              this.lift(n),
              this.look.used,
              this.look.usedEdge,
              ""
            );
            // One green contribution pops out of it.
            const since = (this.time - hit) / 0.55;
            if (since < 1) {
              const up = Math.sin(since * Math.PI * 0.5) * 9;
              this.rect(
                "#2fdc6c",
                x - 3,
                Math.max(0, GROUND - BLOCK_AT - BLOCK - up),
                6,
                6
              );
            }
          }
        }
      }

      if (this.time < this.hurtUntil && this.time % 0.16 < 0.08) return;
      const pose = reduced.matches
        ? "idle"
        : !this.grounded
          ? "jump"
          : this.time % 0.24 < 0.12
            ? "runA"
            : "runB";
      this.bit(pose, this.at);
    }

    /** Nothing further on: Bit looks into the gap. */
    drawEdge() {
      const end = Math.round(this.width * 0.56);
      const next = Math.round(this.width * 0.82);
      this.bricks(0, end);
      this.bricks(next, this.width);
      this.pipe(Math.round(this.width * 0.1), 15);
      // Two bricks have come off the edge.
      this.rect(this.look.loose, end + 4, GROUND + 5, 6, 4);
      this.rect(this.look.earth, end + 11, GROUND + 12, 4, 3);
      this.bit(this.time % 3 > 2.8 ? "blink" : "idle", end - 13);
    }

    drawBump() {
      this.bricks(0, this.width);
      const mid = Math.round(this.width / 2);
      this.block(mid - 6, this.lift(0), "#ff5570", "#8c1f33", BANG);
      this.bit(this.grounded || reduced.matches ? "idle" : "jump", mid - 6);
    }

    bit(pose, x) {
      this.art(BIT[pose], x, GROUND - 16 - Math.round(this.y), COLORS);
    }
  }

  customElements.define("bit-run", BitRun);
})();
