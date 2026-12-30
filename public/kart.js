/*
 * <bit-kart>: Bit in a kart on a curving pixel road. The site's loading
 * screen, and the scene on the 404, error and offline pages.
 *
 * It drives itself until someone steers. One plain file with no imports, on
 * purpose: loading screens show before React runs, and offline.html has to
 * work with nothing but the service worker's cache. Used by
 * src/components/kart/Kart.tsx and public/offline.html.
 *
 *   <bit-kart scene="cliff">whatever goes in the sky</bit-kart>
 *
 * scene: drive (default), cliff, bump, crash, pit or empty.
 */
(() => {
  if (customElements.get("bit-kart")) return;

  // ── Colours ──────────────────────────────────────────────────────────────
  const BG = "#020204";
  const INK = "#05070f";
  const WHITE = "#eef3ff";
  /** The road runs through one branch after another, each with its colour. */
  const ZONES = [
    [
      "MAIN",
      "#2fdc6c",
      ["#06180d", "#0a2414"],
      ["#0d3d20", "#15703a", "#22a854", "#2fdc6c"],
    ],
    [
      "DEV",
      "#22d8ff",
      ["#04161d", "#08222c"],
      ["#0a3543", "#0e6680", "#17a0c2", "#22d8ff"],
    ],
    [
      "FEAT",
      "#b061ff",
      ["#10081c", "#190d2b"],
      ["#2c1650", "#51289a", "#7f40cc", "#b061ff"],
    ],
    [
      "FIX",
      "#ffbe2e",
      ["#181003", "#241906"],
      ["#463007", "#80570c", "#c08b1a", "#ffbe2e"],
    ],
  ].map(([name, line, ground, hills]) => ({ name, line, ground, hills }));
  const ZONE_LENGTH = 230;

  // ── Pixel art ────────────────────────────────────────────────────────────
  const STAR =
    "......#....../.....###...../.....###...../....#####..../#############/.###########./..#########../...#######.../...#######.../..#########../..####.####../..##.....##..";
  const PULL =
    ".###.....#.../#####...##.../##.##..#####./#####...##.##/.###.....#.##/..#........##/..#........##/..#........##/.###......###/#####....####/##.##....##.#/#####....####/.###......###";
  const COMMIT =
    ".....#####...../....#######..../...###...###.../...##.....##.../#####.....#####/#####.....#####/...##.....##.../...###...###.../....#######..../.....#####.....";
  const FORK =
    ".###.....###./#####...#####/##.##...##.##/#####...#####/.###.....###./..##.....##../..#########../...#######.../.....###...../.....###...../....#####..../....##.##..../....#####..../.....###.....";
  const ISSUE =
    "....#####..../..#########../.###.....###./.##.......##./##.........##/##...###...##/##...###...##/##...###...##/##.........##/.##.......##./.###.....###./..#########../....#####....";
  const BUG = [
    "#...........#/.#..kkkkk..#./..#k.....k#../..kookkkook../#kooookoooook/.koowokowook./#kooookoooook/.kooookooook./#.kookkkook.#/...kkkkkkk.../..#.......#..",
    ".#.........#./#...kkkkk...#/.##k.....k##./..kookkkook../.kooookoooook/#koowokowook#/.kooookoooook/#kooookooook#/..kookkkook../.#.kkkkkkk.#./#...........#",
  ];
  /** Letters, 5 wide, one number per row. */
  const FONT = {
    "?": [14, 17, 1, 2, 4, 0, 4],
    A: [14, 17, 31, 17, 17],
    D: [30, 17, 17, 17, 30],
    E: [31, 16, 30, 16, 31],
    F: [31, 16, 30, 16, 16],
    I: [14, 4, 4, 4, 14],
    M: [17, 27, 21, 17, 17],
    N: [17, 25, 21, 19, 17],
    T: [31, 4, 4, 4, 4],
    V: [17, 17, 17, 10, 4],
    X: [17, 10, 4, 10, 17],
    0: [14, 17, 17, 17, 14],
    4: [18, 18, 31, 2, 2],
  };

  const rect = (c, color, x, y, w, h) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const art = (c, rows, palette, x, y) =>
    rows.split("/").forEach((row, j) => {
      for (let i = 0; i < row.length; i++)
        if (palette[row[i]]) rect(c, palette[row[i]], x + i, y + j, 1, 1);
    });
  const write = (c, text, color, x, y, size) => {
    for (const letter of text) {
      FONT[letter].forEach((bits, j) => {
        for (let i = 0; i < 5; i++)
          if (bits & (16 >> i))
            rect(c, color, x + i * size, y + j * size, size, size);
      });
      x += 6 * size;
    }
  };

  const canvas = (w, h) =>
    Object.assign(document.createElement("canvas"), { width: w, height: h });
  /** Draws once into its own canvas; `outline` puts a dark edge around it. */
  const sprite = (w, h, draw, outline = true) => {
    const art = canvas(w, h);
    draw(art.getContext("2d"));
    if (!outline) return art;
    const edge = canvas(w, h);
    const c = edge.getContext("2d");
    c.drawImage(art, 0, 0);
    c.globalCompositeOperation = "source-in";
    rect(c, INK, 0, 0, w, h);
    const out = canvas(w, h);
    const o = out.getContext("2d");
    for (const [x, y] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ])
      o.drawImage(edge, x, y);
    o.drawImage(art, 0, 0);
    return out;
  };
  const cached = (make) => {
    const seen = new Map();
    return (...key) => {
      const id = key.join();
      if (!seen.has(id)) seen.set(id, make(...key));
      return seen.get(id);
    };
  };

  /** `color` faded towards `into`, in eighths. */
  const fade = cached((color, into, eighths) => {
    const mix = [1, 3, 5].map((i) => {
      const [a, b] = [color, into].map((hex) =>
        parseInt(hex.slice(i, i + 2), 16)
      );
      return Math.round(b + ((a - b) * eighths) / 8);
    });
    return `rgb(${mix})`;
  });

  // ── Things on and beside the road ────────────────────────────────────────
  const block = (c, x, y, w, h, [light, color, dark]) => {
    rect(c, dark, x, y, w, h);
    rect(c, color, x, y, w - 2, h - 2);
    rect(c, light, x, y, w, 4);
    rect(c, light, x + 2, y + 6, 3, 3);
  };
  const GREENS = [
    ["#8df7b0", "#2fdc6c", "#17813d"],
    ["#5fe08e", "#1fae52", "#0f6a31"],
  ];
  /** A flat symbol with two pixels of thickness, on a post if `post`. */
  const symbol = (rows, color, dark, post = 0) => {
    const h = rows.split("/").length;
    const w = rows.indexOf("/");
    return sprite(w * 2 + 6, h * 2 + 6 + post, (c) => {
      if (post) rect(c, "#8b93ad", w - 1, h * 2, 6, post + 6);
      c.translate(1, 1);
      c.scale(2, 2);
      art(c, rows, { "#": dark }, 1, 1);
      art(c, rows, { "#": color }, 0, 0);
    });
  };

  const makeSprites = () => ({
    commit: GREENS.map((green) =>
      sprite(22, 20, (c) => block(c, 1, 1, 20, 18, green))
    ),
    star: symbol(STAR, "#ffbe2e", "#a8650a"),
    pull: symbol(PULL, "#c98bff", "#5b22a3"),
    conflict: sprite(54, 30, (c) => {
      rect(c, "#8b93ad", 6, 22, 5, 7);
      rect(c, "#8b93ad", 43, 22, 5, 7);
      rect(c, "#a81f3a", 1, 1, 52, 22);
      rect(c, "#ff4f6d", 1, 5, 50, 16);
      rect(c, "#ff9aac", 1, 1, 52, 4);
      // The << and >> git leaves in a file.
      for (const [x, side] of [
        [9, 1],
        [19, 1],
        [32, -1],
        [42, -1],
      ])
        for (let i = -5; i <= 5; i++)
          rect(c, WHITE, x + side * (Math.abs(i) - 2), 12 + i, 4, 1);
    }),
    bug: BUG.map((rows) =>
      sprite(30, 26, (c) => {
        c.translate(2, 2);
        c.scale(2, 2);
        art(
          c,
          rows,
          { "#": "#ff7a2b", k: "#7c1f12", o: "#ff5a3c", w: "#ffd6a8" },
          0,
          0
        );
      })
    ),
    scenery: [
      // A pine in three steps.
      sprite(40, 62, (c) => {
        rect(c, "#7a4a24", 16, 48, 8, 13);
        for (const [y, w] of [
          [36, 36],
          [22, 28],
          [8, 20],
        ]) {
          rect(c, "#15703a", 20 - w / 2, y, w, 14);
          rect(c, "#22a854", 20 - w / 2, y, w * 0.6, 14);
          rect(c, "#2fdc6c", 20 - w / 2, y, w * 0.6, 3);
        }
        rect(c, "#2fdc6c", 15, 2, 10, 7);
      }),
      // A few weeks of contributions, stacked up.
      sprite(46, 66, (c) => {
        [3, 5, 4].forEach((height, i) => {
          for (let j = 0; j < height; j++) {
            const [x, y] = [1 + i * 15, 53 - j * 13];
            const [light, color, dark] = GREENS[(i * 2 + j) % 3 ? 0 : 1];
            rect(c, dark, x, y, 14, 12);
            rect(c, color, x, y, 12, 10);
            rect(c, light, x, y, 12, 2);
          }
        });
      }),
      symbol(COMMIT, "#ff8a3d", "#8f3c0a", 26),
      symbol(FORK, "#22d8ff", "#0b6d86", 26),
      symbol(ISSUE, "#4b86ff", "#1d3f9c", 26),
    ],
    gates: ZONES.map(({ name, line, hills }) =>
      sprite(200, 96, (c) => {
        for (const x of [1, 183])
          for (let y = 24; y < 95; y += 12)
            block(c, x, y, 16, 11, [WHITE, line, hills[1]]);
        rect(c, hills[1], 1, 1, 198, 26);
        rect(c, INK, 5, 5, 190, 18);
        rect(c, line, 1, 1, 198, 3);
        write(c, name, line, 100 - name.length * 9, 7, 3);
      })
    ),
    /** Mountains made of contribution squares. Tiles sideways. */
    hills: ZONES.map(({ hills }) =>
      sprite(
        320,
        30,
        (c) => {
          for (let i = 0; i < 40; i++) {
            const a = (i / 40) * Math.PI * 2;
            const height = 2.1 + Math.sin(a * 3) + 0.8 * Math.sin(a * 7 + 1);
            for (let j = 0; j < 4 && j < height; j++)
              rect(
                c,
                hills[Math.min(3, (i * 7 + j * 5 + (i % 3) * j) % 5)],
                i * 8,
                23 - j * 8 + 0,
                7,
                7
              );
          }
        },
        false
      )
    ),
  });

  // ── Bit and the kart ─────────────────────────────────────────────────────
  const capAndHair = (c, x, y, brim) => {
    rect(c, "#0f7a38", x - 10 + brim * 5, y + 9, 20, 3);
    rect(c, "#25d366", x - 9, y + 3, 18, 7);
    rect(c, "#25d366", x - 7, y, 14, 4);
    rect(c, "#7df0a5", x - 7, y + 2, 4, 3);
    rect(c, "#0f7a38", x + 6, y + 3, 3, 7);
    rect(c, WHITE, x - 1, y - 2, 3, 2);
  };
  const headBack = (c, x, y, look) => {
    rect(c, "#f8c493", x - 10 + look, y + 13, 20, 4);
    rect(c, "#2a1c1a", x - 9, y + 11, 18, 9);
    rect(c, "#47302b", x - 9, y + 11, 5, 7);
    rect(c, "#d98f5c", x - 5, y + 20, 10, 2);
    // The cheek comes round on the side he looks to.
    if (look)
      rect(
        c,
        "#f8c493",
        look > 0 ? x + 9 - look * 2 : x - 9,
        y + 12,
        look * 2 * Math.sign(look),
        8
      );
    capAndHair(c, x, y, look / 2.5);
    rect(c, "#2a1c1a", x - 3, y + 8, 6, 3);
  };
  const headFront = (c, x, y, eyes) => {
    rect(c, "#2a1c1a", x - 10, y + 11, 20, 6);
    rect(c, "#f8c493", x - 9, y + 11, 18, 11);
    for (const side of [-5, 3]) {
      if (eyes === "dizzy") {
        // Crosses.
        for (let i = 0; i < 4; i++) {
          rect(c, "#0a0d16", x + side - 1 + i, y + 13 + i, 1, 1);
          rect(c, "#0a0d16", x + side + 2 - i, y + 13 + i, 1, 1);
        }
      } else if (eyes === "shut")
        rect(c, "#0a0d16", x + side - 1, y + 15, 4, 1);
      else {
        rect(c, "#0a0d16", x + side, y + 13, 3, 4);
        rect(c, WHITE, x + side + 1, y + 13, 1, 1);
      }
    }
    rect(c, "#d98f5c", x - 1, y + 17, 2, 1);
    rect(c, "#6b2a20", x - 2, y + 19, 4, eyes === "dizzy" ? 2 : 1);
    capAndHair(c, x, y, 0);
    rect(c, "#0f7a38", x - 11, y + 10, 22, 2);
  };
  const wheel = (c, x, y, w, h, turn) => {
    rect(c, "#1b2036", x, y, w, h);
    rect(c, "#39415f", x, y, 2, h);
    for (let i = turn; i < h; i += 4) rect(c, "#0b0e1a", x, y + i, w, 1.5);
  };

  const KART = { w: 64, h: 66, cx: 32 };
  /** The kart from behind. lean is -2..2; `missing` leaves the left wheel off. */
  const drawKart = (c, lean, turn, driver, missing) => {
    const { cx } = KART;
    const ground = KART.h - 2;
    for (const side of [-1, 1])
      wheel(c, cx + side * 17 - 3 + lean * 2, ground - 21, 6, 9, turn);
    // Nose and side pods, further ahead, so they swing with the steering.
    rect(c, "#c98310", cx - 13 + lean * 1.5, ground - 22, 26, 8);
    if (driver) {
      const x = cx + lean * 1.5;
      rect(c, "#174fd0", x - 13, ground - 34, 26, 11); // arms on the wheel
      rect(c, "#f8c493", x - 14 + lean, ground - 26, 4, 4);
      rect(c, "#f8c493", x + 10 + lean, ground - 26, 4, 4);
      rect(c, "#2f7bff", x - 10, ground - 38, 20, 18);
      rect(c, "#7fb0ff", x - 10, ground - 38, 4, 12);
      rect(c, "#174fd0", x + 6, ground - 36, 4, 16);
      rect(c, "#174fd0", x - 6, ground - 38, 12, 5); // hood
      const y = ground - 60;
      if (driver === "back") headBack(c, cx + lean * 2.5, y, lean * 1.5);
      else headFront(c, cx + lean * 2.5, y, driver);
    } else {
      rect(c, "#39415f", cx - 11, ground - 28, 22, 3); // the steering wheel
      rect(c, "#8b93ad", cx - 11, ground - 29, 22, 1);
    }
    // Seat back.
    rect(c, "#2a3048", cx - 11 + lean, ground - 27, 22, 10);
    rect(c, "#465072", cx - 11 + lean, ground - 27, 22, 2);
    // Tail.
    rect(c, "#ffbe2e", cx - 17, ground - 19, 34, 12);
    rect(c, "#ffe08a", cx - 17, ground - 19, 34, 3);
    rect(c, "#c98310", cx - 17, ground - 9, 34, 4);
    rect(c, "#ff4f6d", cx - 15, ground - 14, 6, 4);
    rect(c, "#ff4f6d", cx + 9, ground - 14, 6, 4);
    rect(c, INK, cx - 7, ground - 15, 14, 8);
    rect(c, "#2fdc6c", cx - 5, ground - 13, 4, 4);
    rect(c, "#17813d", cx + 1, ground - 13, 4, 4);
    rect(c, "#8b93ad", cx - 12, ground - 7, 5, 4); // exhausts
    rect(c, "#8b93ad", cx + 7, ground - 7, 5, 4);
    if (missing) rect(c, "#8b93ad", cx - 22, ground - 9, 6, 3);
    else wheel(c, cx - 26, ground - 16, 10, 16, turn);
    wheel(c, cx + 16, ground - 16, 10, 16, turn);
  };
  const kart = cached((lean, turn, driver, missing) =>
    sprite(KART.w, KART.h, (c) => drawKart(c, lean, turn, driver, missing))
  );
  /** Bit on his feet, facing us. */
  const standing = cached((eyes, wrench) =>
    sprite(44, 60, (c) => {
      rect(c, "#3b4963", 14, 45, 7, 10);
      rect(c, "#3b4963", 23, 45, 7, 10);
      rect(c, WHITE, 12, 54, 9, 4);
      rect(c, WHITE, 23, 54, 9, 4);
      rect(c, "#174fd0", 8, 27, 28, 8);
      rect(c, "#2f7bff", 12, 26, 20, 20);
      rect(c, "#174fd0", 12, 43, 20, 3);
      rect(c, "#ffd21a", 21, 28, 2, 15);
      rect(c, "#174fd0", 8, 34, 4, 6);
      rect(c, "#f8c493", 8, 40, 4, 4);
      if (wrench) {
        rect(c, "#174fd0", 33, 22, 5, 9);
        rect(c, "#f8c493", 34, 18, 5, 5);
        rect(c, "#c9d2e4", 35, 6, 3, 13);
        rect(c, "#c9d2e4", 32, 2, 3, 6);
        rect(c, "#c9d2e4", 38, 2, 3, 6);
      } else {
        rect(c, "#174fd0", 32, 34, 4, 6);
        rect(c, "#f8c493", 32, 40, 4, 4);
      }
      headFront(c, 22, 3, eyes);
    })
  );
  const looseWheel = cached(() =>
    sprite(20, 20, (c) => {
      rect(c, "#1b2036", 5, 1, 10, 18);
      rect(c, "#1b2036", 1, 5, 18, 10);
      rect(c, "#1b2036", 3, 3, 14, 14);
      rect(c, "#39415f", 5, 1, 7, 2);
      rect(c, "#c9d2e4", 7, 7, 6, 6);
      rect(c, "#39415f", 9, 9, 2, 2);
    })
  );
  const four04 = cached(() =>
    sprite(140, 46, (c) => {
      let x = 2;
      for (const digit of "404") {
        FONT[digit].forEach((bits, j) => {
          for (let i = 0; i < 5; i++)
            if (bits & (16 >> i)) {
              const y = 2 + j * 8;
              rect(c, "#17813d", x + i * 8 + 1, y + 2, 8, 8);
              rect(c, (i + j) % 3 ? "#2fdc6c" : "#1fae52", x + i * 8, y, 7, 7);
              rect(c, "#8df7b0", x + i * 8, y, 7, 2);
            }
        });
        x += 47;
      }
    })
  );

  // ── The road ─────────────────────────────────────────────────────────────
  const VIEW = 46; // segments ahead
  const Z = 2; // how far in front of the camera the kart is
  const LANES = [-0.62, 0, 0.62];
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIn = (s) => clamp(s / 40, 0, 1);
  const curveAt = (s) =>
    easeIn(s) * (0.022 * Math.sin(s * 0.031) + 0.013 * Math.sin(s * 0.083 + 2));
  const heightAt = (s) =>
    easeIn(s) * (0.5 * Math.sin(s * 0.047) + 0.28 * Math.sin(s * 0.11 + 1));
  const zoneAt = (s) =>
    ZONES[Math.floor(Math.max(0, s) / ZONE_LENGTH) % ZONES.length];

  const BEST = "devtrack:kart-best";
  const readBest = () => {
    try {
      return Number(localStorage.getItem(BEST)) || 0;
    } catch {
      return 0;
    }
  };
  const HEART =
    '<svg viewBox="0 0 9 8" aria-hidden="true"><path d="M1 0h3v1h1V0h3v1h1v3H8v1H7v1H6v1H5v1H4V7H3V6H2V5H1V4H0V1h1z"/></svg>';

  const SHADOW = `
<style>
  :host { position: relative; isolation: isolate; overflow: hidden; background: ${BG}; }
  canvas { position: absolute; inset: 0 auto auto 0; z-index: -1; image-rendering: pixelated; touch-action: pan-y; }
  .hud { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 18px 32px; pointer-events: none; }
  .game { display: flex; align-items: flex-end; gap: 14px 24px; margin-left: auto; color: #f1f4ff; font: 400 26px/1 var(--font-game, "Jersey 10"), system-ui, sans-serif; text-transform: uppercase; }
  .score { display: flex; gap: 24px; }
  .score span { display: grid; gap: 2px; color: #d3d7e4; font-size: 24px; }
  .score b { min-width: 2.6ch; color: #f1f4ff; font-size: clamp(46px, 5vw, 68px); font-weight: 400; line-height: .75; }
  @media (max-width: 640px) { .game { width: 100%; } .score { margin-right: auto; } }
  .lives { display: flex; gap: 6px; padding-bottom: 4px; }
  svg { width: 27px; height: 24px; fill: #ff4f6d; shape-rendering: crispEdges; }
  svg.lost { fill: #2a2d3a; }
  [hidden] { display: none !important; }
  button { --line: #22d8ff; position: relative; isolation: isolate; min-height: 48px; padding: 4px 22px 6px; border: 0; background: var(--line); color: #f1f4ff; font: inherit; font-size: 28px; text-transform: uppercase; white-space: nowrap; cursor: pointer; pointer-events: auto; touch-action: manipulation; }
  button, .over { clip-path: polygon(0 6px, 6px 6px, 6px 0, calc(100% - 6px) 0, calc(100% - 6px) 6px, 100% 6px, 100% calc(100% - 6px), calc(100% - 6px) calc(100% - 6px), calc(100% - 6px) 100%, 6px 100%, 6px calc(100% - 6px), 0 calc(100% - 6px)); }
  button::before, .over::before { content: ""; position: absolute; inset: 3px; z-index: -1; background: #0a0c14; clip-path: inherit; }
  button:hover, button:focus-visible { outline: 0; color: ${INK}; }
  button:hover::before, button:focus-visible::before { opacity: 0; }
  button:focus-visible { background: #f1f4ff; }
  .over { position: absolute; left: 50%; display: grid; justify-items: center; gap: 16px; padding: 26px 40px 28px; background: #ff4f6d; color: #f1f4ff; font: 400 clamp(54px, 9vw, 92px)/.8 var(--font-game, "Jersey 10"), system-ui, sans-serif; text-transform: uppercase; white-space: nowrap; transform: translateX(-50%); isolation: isolate; }
</style>
<canvas role="img"></canvas>
<div class="hud">
  <slot></slot>
  <div class="game">
    <div class="score"><span><b data-score>0</b>Score</span><span><b data-best>0</b>Best</span></div>
    <div class="lives">${HEART.repeat(3)}</div>
    <button type="button" data-drive>Drive</button>
  </div>
</div>
<div role="status"><div class="over" hidden>Game over<button type="button" data-again>Again</button></div></div>`;

  const ALT = {
    drive: "Bit driving a kart. Steer with the left and right arrow keys.",
    cliff:
      "Bit's kart stopped where the road ends, in front of a floating 404.",
    bump: "Bit's kart, smoking, run into a merge conflict.",
    crash: "Bit next to his kart, which lies upside down.",
    pit: "Bit fixing his kart, with bugs running from it.",
    empty: "A parked kart with nobody in it.",
  };

  let sprites;

  class BitKart extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = SHADOW;
      const $ = (selector) => root.querySelector(selector);
      this.view = $("canvas");
      this.c = this.view.getContext("2d", { alpha: false });
      this.ui = {
        hud: $(".hud"),
        score: $("[data-score]"),
        best: $("[data-best]"),
        scores: $(".score"),
        lives: $(".lives"),
        drive: $("[data-drive]"),
        over: $(".over"),
      };
      this.ui.drive.onclick = $("[data-again]").onclick = () => this.play();
      this.view.onpointerdown = (event) => {
        if (this.mode === "drive") this.play();
        else if (this.mode === "over" && this.time > this.endedAt + 0.8)
          this.play();
        if (this.mode !== "play") return;
        this.view.setPointerCapture(event.pointerId);
        this.aim(event);
      };
      this.view.onpointermove = (event) =>
        this.finger !== null && this.aim(event);
      this.view.onpointerup = this.view.onpointercancel = () =>
        (this.finger = null);
      this.frame = this.frame.bind(this);
      this.onKey = this.onKey.bind(this);
    }

    connectedCallback() {
      sprites ??= makeSprites();
      const scene = this.getAttribute("scene");
      this.mode = scene in ALT ? scene : "drive";
      this.view.setAttribute("aria-label", ALT[this.mode]);
      this.still = matchMedia("(prefers-reduced-motion: reduce)");
      this.keys = new Set();
      this.finger = null;
      this.seed = 7;
      this.time = 0;
      this.shift = 0;
      this.best = readBest();
      this.reset();
      // Loading starts mid-race, and that's also the still picture.
      if (this.mode === "drive") for (let i = 0; i < 90; i++) this.step(1 / 30);
      this.score = 0;
      this.showGame();

      this.sizes = new ResizeObserver(() => this.resize());
      this.sizes.observe(this);
      this.sizes.observe(this.ui.hud);
      this.seen = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.wake();
      });
      this.seen.observe(this);
      addEventListener("keydown", this.onKey);
      addEventListener("keyup", this.onKey);
      this.still.onchange = () => this.wake();
    }

    disconnectedCallback() {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.visible = false;
      this.sizes.disconnect();
      this.seen.disconnect();
      this.still.onchange = null;
      removeEventListener("keydown", this.onKey);
      removeEventListener("keyup", this.onKey);
    }

    // ── Controls ──
    play() {
      this.mode = "play";
      this.view.setAttribute("aria-label", ALT.drive);
      this.ui.drive.blur();
      this.reset();
      this.showGame();
      this.wake();
    }

    aim(event) {
      const { left } = this.getBoundingClientRect();
      this.finger = clamp(
        ((event.clientX - left) / this.pixel - this.W / 2) / this.R,
        -1,
        1
      );
    }

    onKey(event) {
      const side = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 }[
        event.key
      ];
      const go = event.key === " ";
      if (!side && !go) return;
      if (event.type === "keyup") {
        this.keys.delete(side);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || !this.visible)
        return;
      const at = event.composedPath()[0];
      if (
        at.closest?.(
          "input, textarea, select, [contenteditable], [role=menu], [role=listbox], [role=tablist], [role=dialog]"
        )
      )
        return;
      if (go && at.closest?.("a, button, summary")) return;
      if (this.mode === "over") {
        if (go && this.time > this.endedAt + 0.8) this.play();
      } else if (this.mode === "drive" || (side && this.mode !== "play"))
        this.play();
      if (side) this.keys.add(side);
      event.preventDefault();
    }

    showGame() {
      const { ui, mode } = this;
      const playing = mode === "play" || mode === "over";
      ui.scores.hidden = !playing && mode !== "drive";
      ui.lives.hidden = !playing;
      ui.drive.hidden = playing;
      ui.over.hidden = mode !== "over";
      if (this.W) this.resize();
      this.showScore();
    }

    showScore() {
      this.ui.score.textContent = this.score;
      this.ui.best.textContent = this.best;
      [...this.ui.lives.children].forEach((heart, i) =>
        heart.classList.toggle("lost", i >= this.hearts)
      );
    }

    // ── The game ──
    random() {
      this.seed = (this.seed * 16807) % 2147483647;
      return this.seed / 2147483647;
    }

    reset() {
      Object.assign(this, {
        pos: 0,
        x: 0,
        lean: 0,
        speed: 8,
        hearts: 3,
        score: 0,
        hurt: 0,
        boost: 0,
        items: [],
        dust: [],
        spawned: 16,
        planted: 4,
      });
      if (this.mode !== "drive" && this.mode !== "play") {
        this.speed = 0;
        this.park();
      }
    }

    /** Fills the road up to the edge of view. `s` is the distance along it. */
    spawn() {
      const { random } = this;
      const roll = random.bind(this);
      const add = (s, x, type, extra) =>
        this.items.push({ s, x, type, n: Math.floor(roll() * 5), ...extra });
      const end = this.pos + VIEW + 2;
      while (this.planted < end) {
        const s = this.planted;
        for (const side of [-1, 1])
          if (roll() < 0.75)
            add(s + roll(), side * (1.65 + roll() * 1.9), "scenery");
        this.planted += 3.2;
        if (
          Math.floor(this.planted / ZONE_LENGTH) > Math.floor(s / ZONE_LENGTH)
        )
          add(Math.ceil(s / ZONE_LENGTH) * ZONE_LENGTH, 0, "gate");
      }
      while (this.spawned < end) {
        const s = this.spawned;
        const lane = Math.floor(roll() * 3);
        const other = (lane + 1 + Math.floor(roll() * 2)) % 3;
        const kind = roll();
        if (kind < 0.5) {
          for (let i = 0; i < 5; i++) add(s + i * 1.7, LANES[lane], "commit");
          if (roll() < 0.6) add(s + 4, LANES[other], "conflict");
        } else if (kind < 0.76) {
          add(s + 2, LANES[other], "conflict");
          add(s + 2, LANES[3 - lane - other], "conflict");
          add(s + 2, LANES[lane], "commit");
        } else if (kind < 0.9) {
          add(s + 3, LANES[other], "bug", {
            dx: other === 1 ? 0.35 : -0.35 * Math.sign(LANES[other]),
          });
          add(s + 5, LANES[lane], "commit");
        } else add(s + 3, LANES[lane], kind < 0.965 ? "star" : "pull");
        this.spawned += 11 + this.speed * 0.25;
      }
      this.items.sort((a, b) => a.s - b.s);
      while (this.items[0]?.s < this.pos + 0.6) this.items.shift();
    }

    /** Where the autopilot wants to be: past the next hazard, at the next prize. */
    chooseLane() {
      const cost = LANES.map((x) => Math.abs(x - this.x) * 0.6);
      const wayPast = this.boost > 0;
      for (const { s, x, type } of this.items) {
        const ahead = s - this.pos - Z;
        if (ahead < -0.4 || ahead > 17 || type === "scenery" || type === "gate")
          continue;
        const bad = type === "conflict" || type === "bug";
        LANES.forEach((lane, i) => {
          if (Math.abs(lane - x) > 0.45) return;
          cost[i] += bad
            ? wayPast
              ? 0
              : 60 / (ahead + 2)
            : -(type === "commit" ? 3 : 8) / (ahead + 3);
        });
      }
      return LANES[cost.indexOf(Math.min(...cost))];
    }

    step(dt) {
      this.time += dt;
      this.dust = this.dust.filter((p) => (p.life -= dt) > 0);
      for (const p of this.dust) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += (p.g ?? 0) * dt;
      }
      const racing = this.mode === "drive" || this.mode === "play";
      if (!racing && this.mode !== "over") return this.sceneStep(dt);

      const driven = this.mode === "play";
      let steer = 0;
      if (this.mode === "drive")
        steer = clamp((this.chooseLane() - this.x) * 5, -1, 1);
      else if (driven && this.finger !== null)
        steer = clamp((this.finger - this.x) * 7, -1, 1);
      else if (driven)
        steer = [...this.keys].reduce((sum, side) => sum + side, 0);
      this.lean = lerp(this.lean, steer, 1 - Math.exp(-dt * 11));

      const grass = Math.abs(this.x) > 1;
      let top =
        this.mode === "over"
          ? 0
          : driven
            ? Math.min(25, 14 + this.pos / 90)
            : 15;
      if (this.boost > 0) top += 9;
      else if (grass) top *= 0.5;
      this.speed = lerp(
        this.speed,
        top,
        1 - Math.exp(-dt * (this.mode === "over" ? 3 : 1.6))
      );
      this.boost -= dt;
      this.hurt -= dt;
      const bend = curveAt(this.pos + Z);
      const pull = driven ? bend * this.speed * 1.1 : 0;
      this.x = clamp(
        this.x + (this.lean * 2.1 * Math.min(1, this.speed / 8) - pull) * dt,
        -1.3,
        1.3
      );
      this.pos += this.speed * dt;
      this.shift += bend * this.speed * dt * 60;
      this.spawn();

      const at = this.pos + Z;
      this.items = this.items.filter((item) => {
        if (item.type === "bug") {
          item.x += item.dx * dt;
          if (Math.abs(item.x) > 0.8) item.dx *= -1;
        }
        if (item.type === "scenery" || item.type === "gate") return true;
        const bad = item.type === "conflict" || item.type === "bug";
        if (
          Math.abs(item.s - at) > 0.3 + this.speed * dt * 0.5 ||
          Math.abs(item.x - this.x) > (bad ? 0.46 : 0.42)
        )
          return true;
        if (!bad) {
          this.score += { commit: 10, star: 50, pull: 100 }[item.type];
          if (item.type === "pull") this.boost = 4;
          this.burst(
            { commit: "#2fdc6c", star: "#ffbe2e", pull: "#b061ff" }[item.type]
          );
        } else if (this.boost > 0) {
          this.score += 30;
          this.burst("#ff4f6d");
        } else if (!driven || this.hurt > 0) return true;
        else {
          this.hearts--;
          this.hurt = 1.6;
          this.speed *= 0.35;
          this.burst("#ff4f6d");
          if (!this.hearts) this.end();
        }
        if (driven) this.keepBest();
        this.showScore();
        return false;
      });
    }

    end() {
      this.mode = "over";
      this.endedAt = this.time;
      this.showGame();
    }

    /** Saved as it happens: the page can load at any moment. */
    keepBest() {
      if (this.score <= this.best) return;
      this.best = this.score;
      try {
        localStorage.setItem(BEST, this.best);
      } catch {
        // Private mode: the score lasts as long as the page.
      }
    }

    /** Pixels thrown up from the kart, in canvas pixels from its wheels. */
    burst(color) {
      for (let i = 0; i < 12; i++)
        this.puff({
          x: (this.random() - 0.5) * 30,
          y: -14 - this.random() * 16,
          vx: (this.random() - 0.5) * 130,
          vy: -40 - this.random() * 70,
          g: 260,
          life: 0.5,
          size: 3,
          color,
        });
    }

    puff(p) {
      if (this.dust.length < 80) this.dust.push(p);
    }

    // ── Standing still: 404, errors ──
    park() {
      const put = (z, x, type, extra) =>
        this.items.push({ s: this.pos + z, x, type, n: 0, ...extra });
      if (this.mode === "cliff") return;
      this.pos = 60;
      for (let i = 0; i < 14; i++) {
        const side = i % 2 ? 1 : -1;
        put(3.5 + i * 2.6, side * (1.75 + ((i * 7) % 5) * 0.3), "scenery", {
          n: (i * 3) % 5,
        });
      }
      if (this.mode === "bump") put(2.35, 0, "conflict");
      if (this.mode === "pit")
        for (let i = 0; i < 3; i++)
          put(2.6 + i * 1.5, 0.5 - i * 0.5, "bug", { dx: 0.3 + i * 0.12 });
      if (this.mode === "empty") put(8, -0.55, "bug", { dx: 0.25 });
    }

    sceneStep(dt) {
      for (const item of this.items)
        if (item.type === "bug") {
          item.x += item.dx * dt;
          if (Math.abs(item.x) > 1.1) item.dx *= -1;
        }
      const every = (seconds) =>
        Math.floor(this.time / seconds) >
        Math.floor((this.time - dt) / seconds);
      const smoke = { bump: [0, -30], crash: [-34, -24], pit: [-18, -20] }[
        this.mode
      ];
      if (smoke && every(0.16))
        this.puff({
          x: smoke[0] + (this.random() - 0.5) * 14,
          y: smoke[1],
          vx: 6 + this.random() * 8,
          vy: -26,
          life: 1.5,
          size: 4 + this.random() * 4,
          color: this.random() < 0.5 ? "#565d78" : "#8b93ad",
        });
      if (this.mode === "empty" && every(0.35))
        this.puff({
          x: -10,
          y: -6,
          vx: -12,
          vy: -10,
          life: 0.8,
          size: 3,
          color: "#8b93ad",
        });
      if (this.mode === "cliff" && every(0.7))
        this.crumb = { t: this.time, lane: Math.floor(this.random() * 6) };
    }

    // ── Drawing ──
    resize() {
      const { clientWidth: w, clientHeight: h } = this;
      if (!w || !h) return;
      const dpr = devicePixelRatio || 1;
      // Whole device pixels per art pixel, or the pixels come out uneven.
      const zoom = Math.max(
        1,
        Math.round(Math.max(1.5, Math.min(h / 165, w / 165)) * dpr)
      );
      this.pixel = zoom / dpr;
      const W = Math.ceil((w * dpr) / zoom);
      const H = Math.ceil((h * dpr) / zoom);
      if (W !== this.W || H !== this.H) {
        this.W = this.view.width = W;
        this.H = this.view.height = H;
        this.view.style.width = `${W * this.pixel}px`;
        this.view.style.height = `${H * this.pixel}px`;
      }
      // The horizon stays under the text, whatever the text is.
      const hud = this.ui.hud;
      const text = (hud.offsetTop + hud.offsetHeight) / this.pixel;
      this.horizon = Math.round(clamp(Math.max(H * 0.3, text + 36), 0, H - 58));
      const margin = Math.round(Math.max(7, H * 0.06));
      this.wheels = H - margin;
      this.drop = this.wheels - this.horizon;
      this.R = Math.min(W * 0.42, this.drop * 1.2);
      // Game over goes above the kart, but not over the score.
      const { over } = this.ui;
      const above = (H - this.wheels + KART.h + 6) * this.pixel;
      const room = h - hud.offsetTop - hud.offsetHeight - over.offsetHeight - 8;
      over.style.bottom = `${Math.min(above, room)}px`;
      this.draw();
    }

    wake() {
      const moving =
        this.visible && (!this.still.matches || this.mode === "play");
      if (moving && !this.raf) {
        this.last = 0;
        this.raf = requestAnimationFrame(this.frame);
      } else if (!moving && this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    }

    frame(now) {
      this.raf = 0;
      if (this.last) this.step(Math.min(0.05, (now - this.last) / 1000));
      if (this.W) this.draw();
      this.last = now;
      // Reduced motion: stop on the game over screen instead of driving on.
      if (this.still.matches && this.mode !== "play") return;
      this.raf = requestAnimationFrame(this.frame);
    }

    draw() {
      const { c, W, H, R, horizon, pos } = this;
      const cliff = this.mode === "cliff";
      const eye = heightAt(pos + Z) + this.drop / R;
      const camera = this.x * 0.55;
      const middle = W / 2;
      const base = Math.floor(pos) + 1;
      const half = (z) => (R * Z) / z;
      rect(c, BG, 0, 0, W, H);

      let clip = H;
      let edge = H; // where the road stops
      let x = 0;
      let dx = curveAt(base) * (base - pos);
      const road = [];
      let near = null;
      for (let n = 0; n <= VIEW; n++) {
        const s = base + n;
        const z = Math.max(0.7, s - pos);
        const w = half(z);
        const far = {
          s,
          x,
          w,
          cx: middle + (x - camera) * w,
          y: Math.round(horizon + (eye - heightAt(s)) * w),
        };
        if (near && far.y < clip) {
          const top = far.y;
          if (!cliff || n < 8) {
            this.drawSegment(near, far, clip, cliff);
            edge = top;
          }
          clip = top;
        }
        road.push({ x, clip });
        near = far;
        x += dx;
        dx += curveAt(s);
      }

      if (cliff) this.drawVoid(half, eye, camera, edge);
      else {
        const hills = sprites.hills[ZONES.indexOf(zoneAt(pos))];
        const offset = (((this.shift + camera * 6) % 320) + 320) % 320;
        for (let i = -offset; i < W; i += 320)
          c.drawImage(hills, Math.round(i), clip - 30);
      }

      const kartAt = pos + Z;
      let drawn = false;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        if (!drawn && item.s <= kartAt) {
          this.drawBit();
          drawn = true;
        }
        const at = item.s - base;
        const n = Math.floor(at);
        if (n >= VIEW || item.s - pos < 0.7) continue;
        const from = road[Math.max(0, n)];
        const to = road[Math.max(0, n) + 1];
        const w = half(item.s - pos);
        const wx = lerp(from.x, to.x, at - n);
        this.drawItem(
          item,
          middle + (wx + item.x - camera) * w,
          horizon + (eye - heightAt(item.s)) * w,
          w,
          from.clip
        );
      }
      if (!drawn) this.drawBit();
    }

    drawBit() {
      const { c, dust, mode } = this;
      const x = this.W / 2 + this.x * 0.45 * this.R;
      const flying = () => {
        for (const p of dust)
          rect(c, p.color, x + p.x, this.wheels + p.y, p.size, p.size);
      };
      // Prizes burst behind him, smoke rises in front.
      const racing = mode === "drive" || mode === "play";
      if (racing) flying();
      this.drawKart();
      if (!racing) flying();
    }

    drawSegment(near, far, clip, cliff) {
      const { c, W } = this;
      const zone = zoneAt(near.s);
      const depth = clamp(
        Math.ceil(9 - ((near.s - this.pos) / VIEW) * 9),
        1,
        8
      );
      const odd = near.s & 1;
      const fog = cliff ? BG : zone.ground[0];
      const tint = (color) => fade(color, fog, depth);
      const top = Math.max(0, far.y);
      if (!cliff)
        rect(c, tint(zone.ground[(near.s >> 1) & 1]), 0, top, W, clip - top);
      const surface = tint(odd ? "#1a1e2f" : "#20253a");
      const kerb = tint(odd ? zone.line : WHITE);
      const gone = cliff && near.s - this.pos > 4;
      for (let y = top; y < clip; y++) {
        const t = clamp((near.y - y) / (near.y - far.y || 1), 0, 1);
        const w = lerp(near.w, far.w, t);
        const x = lerp(near.cx, far.cx, t);
        const edge = Math.max(1, w * 0.13);
        if (gone) {
          // The last stretch has lost some of its blocks.
          for (let i = 0; i < 6; i++)
            if ((near.s * 5 + i * 11) % 7 > (near.s - this.pos - 4) * 1.5)
              rect(
                c,
                i % 2 ? surface : tint("#2b3150"),
                x - w + (i * w) / 3,
                y,
                w / 3 - 1,
                1
              );
          continue;
        }
        rect(c, kerb, x - w - edge, y, 2 * (w + edge), 1);
        rect(c, surface, x - w, y, 2 * w, 1);
        if (odd && w > 10) {
          const line = Math.max(1, w * 0.035);
          for (const lane of [-0.33, 0.33])
            rect(c, tint("#c9d2e4"), x + lane * w - line / 2, y, line, 1);
        }
      }
    }

    /** Past the end of the road there is only a 404, and blocks falling. */
    drawVoid(half, eye, camera, edge) {
      const { c, W, horizon } = this;
      const image = four04();
      const size = Math.max(1, Math.floor((W * 0.8) / image.width));
      const w = image.width * size;
      const bob = Math.round(Math.sin(this.time * 1.6) * 2);
      c.drawImage(
        image,
        Math.round((W - w) / 2),
        Math.max(horizon - 30, edge - image.height * size - 4) + bob,
        w,
        image.height * size
      );
      if (!this.crumb) return;
      const t = this.time - this.crumb.t;
      const s = half(7.5);
      rect(
        c,
        "#2b3150",
        W / 2 + ((this.crumb.lane - 3) / 3 - camera) * s,
        horizon + eye * s + 40 * t * t * 4,
        s / 3,
        s / 5
      );
    }

    drawItem({ type, n, x: side, s }, x, y, w, clip) {
      const { c } = this;
      const hop = (rate) => Math.abs(Math.sin(this.time * rate + s)) * w * 0.05;
      let image;
      let width;
      if (type === "commit")
        [image, width, y] = [
          sprites.commit[n % 2],
          0.26,
          y - w * 0.05 - hop(3),
        ];
      else if (type === "star")
        [image, width, y] = [sprites.star, 0.38, y - w * 0.06 - hop(4)];
      else if (type === "pull")
        [image, width, y] = [sprites.pull, 0.42, y - w * 0.06 - hop(4)];
      else if (type === "conflict") [image, width] = [sprites.conflict, 0.58];
      else if (type === "bug")
        [image, width] = [sprites.bug[Math.floor(this.time * 8) & 1], 0.36];
      else if (type === "gate")
        [image, width] = [sprites.gates[ZONES.indexOf(zoneAt(s))], 2.9];
      else {
        image = sprites.scenery[n];
        width = (image.width / 100) * (1.15 + (Math.abs(side) % 0.3));
      }
      const W = Math.round(width * w);
      const H = Math.round((W * image.height) / image.width);
      if (W < 2 || H < 2) return;
      const top = Math.round(y - H);
      // Hidden behind the crest of a hill?
      const shown = Math.min(H, clip - top);
      if (shown <= 0) return;
      c.globalAlpha = clamp((VIEW - (s - this.pos)) / 9, 0, 1);
      c.drawImage(
        image,
        0,
        0,
        image.width,
        (image.height * shown) / H,
        Math.round(x - W / 2),
        top,
        W,
        shown
      );
      c.globalAlpha = 1;
    }

    drawKart() {
      const { c, W, R, mode, time } = this;
      const x = Math.round(W / 2 + this.x * 0.45 * R);
      const y = this.wheels;
      const shadow = (w) => {
        c.globalAlpha = 0.45;
        rect(c, "#000000", x - w / 2, y - 3, w, 5);
        c.globalAlpha = 1;
      };
      const put = (image, dx, dy = 0) =>
        c.drawImage(
          image,
          x + dx - Math.round(image.width / 2),
          y - image.height + 2 + dy
        );
      const blink = time % 3.4 < 0.12 ? "shut" : "open";

      if (mode === "crash" || mode === "pit") {
        const pit = mode === "pit";
        shadow(100);
        if (pit) {
          rect(c, "#8b93ad", x - 38, y - 9, 6, 8); // the jack
          put(kart(0, 0, "", 1), -16);
          put(looseWheel(), -50);
          put(standing(blink, 1), 34, time % 1.2 < 0.6 ? 0 : 1);
        } else {
          c.save();
          c.translate(x - 26, y - 32);
          c.scale(1, -1);
          c.drawImage(kart(0, (time * 6) & 3, "", 0), -KART.cx, -KART.h);
          c.restore();
          put(looseWheel(), 6);
          put(standing("dizzy", 0), 34);
          this.drawStars(x + 34, y - 60);
        }
        return;
      }
      if (this.hurt > 0 && mode === "play" && time % 0.16 < 0.08) return;
      const parked = mode !== "drive" && mode !== "play";
      const lean = Math.round(this.lean * 2);
      const turn = Math.floor(this.pos * 6) & 3;
      let driver = "back";
      if (mode === "empty") driver = "";
      else if (mode === "cliff") driver = time % 5 < 3.2 ? blink : "back";
      else if (mode === "bump" || mode === "over") driver = "dizzy";
      const grass = Math.abs(this.x) > 1 && !parked;
      const bump =
        this.speed > 1
          ? (Math.floor(time * (grass ? 24 : 9)) & 1) * (grass ? 2 : 1)
          : Math.floor(time * 7) & 1;
      const hit =
        this.hurt > 1.2
          ? Math.sin(((1.6 - this.hurt) / 0.4) * Math.PI) * 12
          : 0;
      shadow(54);
      if (this.boost > 0)
        for (const side of [-10, 9]) {
          const flame = 6 + (Math.floor(time * 20) & 1) * 4;
          rect(c, "#22d8ff", x + side - 2, y - 7, 5, flame);
          rect(c, WHITE, x + side - 1, y - 7, 3, flame - 4);
        }
      put(kart(lean, turn, driver, 0), 0, -bump - hit);
      if (!driver)
        write(c, "?", "#22d8ff", x - 9, y - 64 + Math.sin(time * 2.4) * 2, 4);
      if (driver === "dizzy") this.drawStars(x, y - 62);
    }

    /** Seeing stars. */
    drawStars(x, y) {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 3 + (i * Math.PI * 2) / 3;
        const px = Math.round(x + Math.cos(a) * 17);
        const py = Math.round(y + Math.sin(a) * 4);
        rect(this.c, "#ffbe2e", px - 1, py - 3, 3, 7);
        rect(this.c, "#ffbe2e", px - 3, py - 1, 7, 3);
      }
    }
  }

  customElements.define("bit-kart", BitKart);
})();
