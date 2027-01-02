#!/usr/bin/env node
/**
 * Draws the block art on the share cards: the trophies, the pyramid, the
 * question mark, the duel towers, the year road and Bit. Same mascot and same
 * dark glass and lit blocks as the 3D scenes on the site, but rendered here
 * once, because the card renderer (next/og) can only place finished pictures.
 *
 *   node scripts/generate-share-art.mjs            every picture
 *   node scripts/generate-share-art.mjs ask duel   only these
 *   node scripts/generate-share-art.mjs --draft --out some/folder gold
 *   node scripts/generate-share-art.mjs --guest-card
 *   node scripts/generate-share-art.mjs --thumbs
 *
 * Writes public/og/art/<name>.png. Everything fades to the cards' ground
 * colour at the edges, so a card can place a picture anywhere at any size.
 * Needs only sharp. Takes about a minute per picture. The email pictures are
 * drawn with the same blocks by scripts/generate-email-art.mjs.
 *
 * --guest-card draws public/og/whats-this-devs-score.png, the finished card
 * for people who aren't on DevTrack, from the pictures already there. --thumbs
 * makes public/og/thumb/<name>.webp, the backdrop buttons in the share studio;
 * run it after redrawing a picture.
 */
import { mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const WIDTH = 960;
const HEIGHT = 840;
/** The cards' ground, `CARD_GROUND` in share-card.tsx. */
const GROUND = [2, 2, 4];

const TIERS = {
  bronze: "#d9955c",
  silver: "#a9b9d6",
  gold: "#ffbe2e",
  platinum: "#2fe0cd",
  diamond: "#7a9dff",
  legend: "#c582ff",
};
const CYAN = "#22d8ff";
const ORANGE = "#ff7a2a";
const GREEN = "#2fe06a";
/** The colours a card can be in besides its tier's: CARD_ACCENTS in card-spec.ts. */
const ACCENTS = {
  cyan: CYAN,
  green: GREEN,
  orange: ORANGE,
  pink: "#ff5fae",
};

// ── Small maths ──────────────────────────────────────────────────────────

const srgbToLinear = (v) =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const linearToSrgb = (v) =>
  v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
const colour = (hex, k = 1) =>
  [1, 3, 5].map(
    (i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16) / 255) * k
  );

function randomFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Row-major 3x4 affine matrices: [r00 r01 r02 tx, r10 ...]. */
const mul = (a, b) => {
  const out = new Array(12);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++)
      out[r * 4 + c] =
        a[r * 4] * b[c] +
        a[r * 4 + 1] * b[4 + c] +
        a[r * 4 + 2] * b[8 + c] +
        (c === 3 ? a[r * 4 + 3] : 0);
  return out;
};
const move = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
const size = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
const turnX = (a) => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
};
const turnY = (a) => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
};
const turnZ = (a) => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
};
const chain = (...ms) => ms.reduce(mul);
function invert(m) {
  const [a, b, c, tx, d, e, f, ty, g, h, i, tz] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const r = [
    (e * i - f * h) / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    (d * h - e * g) / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ];
  const t = [0, 3, 6].map((k) => -(r[k] * tx + r[k + 1] * ty + r[k + 2] * tz));
  return [
    r[0],
    r[1],
    r[2],
    t[0],
    r[3],
    r[4],
    r[5],
    t[1],
    r[6],
    r[7],
    r[8],
    t[2],
  ];
}

// ── Blocks ───────────────────────────────────────────────────────────────

/**
 * A set of unit blocks on a grid, placed in the world by `matrix`.
 * `cells`: [x, y, z, material]; a material is { a: albedo, e?: light, g?: gloss }.
 */
function blocks(cells, matrix) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const c of cells)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], c[k]);
      hi[k] = Math.max(hi[k], c[k]);
    }
  const n = [0, 1, 2].map((k) => hi[k] - lo[k] + 1);
  const data = new Uint16Array(n[0] * n[1] * n[2]);
  const materials = [];
  const ids = new Map();
  for (const [x, y, z, mat] of cells) {
    let id = ids.get(mat);
    if (!id) {
      materials.push(mat);
      id = materials.length;
      ids.set(mat, id);
    }
    data[x - lo[0] + n[0] * (y - lo[1] + n[1] * (z - lo[2]))] = id;
  }
  const m = mul(matrix, move(lo[0] - 0.5, lo[1] - 0.5, lo[2] - 0.5));
  const inv = invert(m);
  // Face normals in the world: the inverse transpose's columns.
  const normals = [0, 1, 2].map((k) =>
    norm([inv[k * 4], inv[k * 4 + 1], inv[k * 4 + 2]])
  );
  return { n, data, materials, m, inv, normals, light: new Map() };
}

const hit = { t: 0, obj: null, i: 0, axis: 0, sign: 0, p: [0, 0, 0] };

/** Nearest block along the ray, written into `hit`; false for none. */
function trace(world, ox, oy, oz, dx, dy, dz, far, shadow) {
  let best = far;
  let found = false;
  for (const obj of world) {
    const v = obj.inv;
    const o0 = v[0] * ox + v[1] * oy + v[2] * oz + v[3];
    const o1 = v[4] * ox + v[5] * oy + v[6] * oz + v[7];
    const o2 = v[8] * ox + v[9] * oy + v[10] * oz + v[11];
    let d0 = v[0] * dx + v[1] * dy + v[2] * dz;
    let d1 = v[4] * dx + v[5] * dy + v[6] * dz;
    let d2 = v[8] * dx + v[9] * dy + v[10] * dz;
    if (Math.abs(d0) < 1e-9) d0 = 1e-9;
    if (Math.abs(d1) < 1e-9) d1 = 1e-9;
    if (Math.abs(d2) < 1e-9) d2 = 1e-9;
    const [n0, n1, n2] = obj.n;
    const i0 = 1 / d0;
    const i1 = 1 / d1;
    const i2 = 1 / d2;
    const a0 = d0 > 0 ? -o0 * i0 : (n0 - o0) * i0;
    const b0 = d0 > 0 ? (n0 - o0) * i0 : -o0 * i0;
    const a1 = d1 > 0 ? -o1 * i1 : (n1 - o1) * i1;
    const b1 = d1 > 0 ? (n1 - o1) * i1 : -o1 * i1;
    const a2 = d2 > 0 ? -o2 * i2 : (n2 - o2) * i2;
    const b2 = d2 > 0 ? (n2 - o2) * i2 : -o2 * i2;
    let axis = 0;
    let t = a0;
    if (a1 > t) ((t = a1), (axis = 1));
    if (a2 > t) ((t = a2), (axis = 2));
    const end = Math.min(b0, b1, b2, best);
    if (t >= end || end <= 0) continue;
    if (t < 0) t = 0;
    let x = Math.min(
      n0 - 1,
      Math.max(
        0,
        Math.floor(o0 + d0 * t + (axis === 0 ? Math.sign(d0) * 1e-6 : 0))
      )
    );
    let y = Math.min(
      n1 - 1,
      Math.max(
        0,
        Math.floor(o1 + d1 * t + (axis === 1 ? Math.sign(d1) * 1e-6 : 0))
      )
    );
    let z = Math.min(
      n2 - 1,
      Math.max(
        0,
        Math.floor(o2 + d2 * t + (axis === 2 ? Math.sign(d2) * 1e-6 : 0))
      )
    );
    const s0 = d0 > 0 ? 1 : -1;
    const s1 = d1 > 0 ? 1 : -1;
    const s2 = d2 > 0 ? 1 : -1;
    const e0 = Math.abs(i0);
    const e1 = Math.abs(i1);
    const e2 = Math.abs(i2);
    let t0 = (x + (d0 > 0 ? 1 : 0) - o0) * i0;
    let t1 = (y + (d1 > 0 ? 1 : 0) - o1) * i1;
    let t2 = (z + (d2 > 0 ? 1 : 0) - o2) * i2;
    for (;;) {
      const i = x + n0 * (y + n1 * z);
      if (obj.data[i]) {
        if (t < best && t > 1e-7) {
          best = t;
          found = true;
          if (shadow) return true;
          hit.t = t;
          hit.obj = obj;
          hit.i = i;
          hit.axis = axis;
          hit.sign = -[s0, s1, s2][axis];
          hit.p[0] = o0 + d0 * t - x;
          hit.p[1] = o1 + d1 * t - y;
          hit.p[2] = o2 + d2 * t - z;
        }
        break;
      }
      if (t0 < t1 && t0 < t2) {
        t = t0;
        t0 += e0;
        x += s0;
        axis = 0;
        if (x < 0 || x >= n0) break;
      } else if (t1 < t2) {
        t = t1;
        t1 += e1;
        y += s1;
        axis = 1;
        if (y < 0 || y >= n1) break;
      } else {
        t = t2;
        t2 += e2;
        z += s2;
        axis = 2;
        if (z < 0 || z >= n2) break;
      }
      if (t > best) break;
    }
  }
  return found;
}

// ── Light ────────────────────────────────────────────────────────────────

/** Texels per block face along each side; light is smooth between them. */
const TEXELS = 4;

function renderer(scene, samples) {
  const { world, lamps, sky } = scene;
  const rnd = randomFrom(scene.seed ?? 7);

  /** Light arriving from the lamps at a point, shadows included. */
  function fromLamps(p, n, out, throughput) {
    for (const lamp of lamps) {
      const d = norm(lamp.to.map((v) => v + (rnd() - 0.5) * lamp.soft));
      const cos = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      if (cos <= 0) continue;
      if (trace(world, p[0], p[1], p[2], d[0], d[1], d[2], 1e9, true)) continue;
      for (let k = 0; k < 3; k++)
        out[k] += throughput[k] * lamp.colour[k] * cos;
    }
  }

  /** Average light arriving at a point with normal n. */
  function gather(p, n, count) {
    const out = [0, 0, 0];
    const t = norm(
      Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0])
    );
    const b = cross(n, t);
    const side = Math.ceil(Math.sqrt(count));
    for (let s = 0; s < side * side; s++) {
      let pos = p;
      let [nn, tt, bb] = [n, t, b];
      const thr = [1, 1, 1];
      let u1 = ((s % side) + rnd()) / side;
      let u2 = (Math.floor(s / side) + rnd()) / side;
      for (let bounce = 0; ; bounce++) {
        fromLamps(pos, nn, out, thr);
        if (bounce === 3) break;
        const r = Math.sqrt(u1);
        const phi = 2 * Math.PI * u2;
        const [x, y, z] = [
          r * Math.cos(phi),
          r * Math.sin(phi),
          Math.sqrt(1 - u1),
        ];
        const d = [0, 1, 2].map((k) => x * tt[k] + y * bb[k] + z * nn[k]);
        const got = trace(
          world,
          pos[0],
          pos[1],
          pos[2],
          d[0],
          d[1],
          d[2],
          1e9,
          false
        );
        const floorT = d[1] < 0 ? -pos[1] / d[1] : Infinity;
        if (floorT > 1e-6 && (!got || floorT < hit.t)) {
          // The floor is nearly black: it gives back almost nothing.
          break;
        }
        if (!got) {
          for (let k = 0; k < 3; k++)
            out[k] += thr[k] * sky[k] * (0.4 + 0.6 * Math.max(0, d[1]));
          break;
        }
        const mat = hit.obj.materials[hit.obj.data[hit.i] - 1];
        if (mat.e) {
          for (let k = 0; k < 3; k++) out[k] += thr[k] * mat.e[k];
          break;
        }
        for (let k = 0; k < 3; k++) thr[k] *= mat.a[k];
        const nw = hit.obj.normals[hit.axis];
        nn = nw.map((v) => v * hit.sign);
        const [hx, hy, hz] = [0, 1, 2].map(
          (k) => pos[k] + d[k] * hit.t + nn[k] * 1e-4
        );
        pos = [hx, hy, hz];
        tt = norm(
          Math.abs(nn[1]) < 0.9 ? cross(nn, [0, 1, 0]) : cross(nn, [1, 0, 0])
        );
        bb = cross(nn, tt);
        u1 = rnd();
        u2 = rnd();
      }
    }
    return out.map((v) => v / (side * side));
  }

  /** Light on a block face at (u, v), from a small grid worked out once per face. */
  function faceLight(obj, i, axis, sign, u, v, out) {
    const key = i * 6 + axis * 2 + (sign > 0 ? 1 : 0);
    let map = obj.light.get(key);
    if (!map) {
      map = new Float32Array(TEXELS * TEXELS * 3);
      const cell = [
        i % obj.n[0],
        Math.floor(i / obj.n[0]) % obj.n[1],
        Math.floor(i / (obj.n[0] * obj.n[1])),
      ];
      const n = obj.normals[axis].map((x) => x * sign);
      const [ua, va] = [(axis + 1) % 3, (axis + 2) % 3];
      for (let a = 0; a < TEXELS; a++)
        for (let b = 0; b < TEXELS; b++) {
          const q = [...cell];
          q[axis] += sign > 0 ? 1 : 0;
          q[ua] += (a + 0.5) / TEXELS;
          q[va] += (b + 0.5) / TEXELS;
          const p = [0, 1, 2].map(
            (r) =>
              obj.m[r * 4] * q[0] +
              obj.m[r * 4 + 1] * q[1] +
              obj.m[r * 4 + 2] * q[2] +
              obj.m[r * 4 + 3] +
              n[r] * 1e-3
          );
          map.set(gather(p, n, samples), (a + TEXELS * b) * 3);
        }
      obj.light.set(key, map);
    }
    const fu = Math.min(TEXELS - 1, Math.max(0, u * TEXELS - 0.5));
    const fv = Math.min(TEXELS - 1, Math.max(0, v * TEXELS - 0.5));
    const [iu, iv] = [
      Math.min(TEXELS - 2, Math.floor(fu)),
      Math.min(TEXELS - 2, Math.floor(fv)),
    ];
    const [ru, rv] = [fu - iu, fv - iv];
    for (let k = 0; k < 3; k++) {
      const at = (a, b) => map[(a + TEXELS * b) * 3 + k];
      out[k] =
        (at(iu, iv) * (1 - ru) + at(iu + 1, iv) * ru) * (1 - rv) +
        (at(iu, iv + 1) * (1 - ru) + at(iu + 1, iv + 1) * ru) * rv;
    }
  }

  const E = [0, 0, 0];
  /** Colour seen along a ray. `depth` counts mirror bounces. */
  function look(o, d, depth) {
    const got = trace(world, o[0], o[1], o[2], d[0], d[1], d[2], 1e9, false);
    const floorT = d[1] < 0 ? -o[1] / d[1] : Infinity;
    if (floorT > 1e-6 && (!got || floorT < hit.t)) {
      if (depth > 0) return [0, 0, 0];
      // A dark mirror, fading out with distance.
      const p = [0, 1, 2].map((k) => o[k] + d[k] * floorT);
      const fade = Math.exp(
        -Math.hypot(p[0] - scene.centre[0], p[2] - scene.centre[1]) /
          scene.floorFade
      );
      if (fade < 0.02) return [0, 0, 0];
      p[1] = 1e-4;
      const seen = look(p, [d[0], -d[1], d[2]], 1);
      return seen.map((v) => v * 0.34 * fade);
    }
    if (!got) return [0, 0, 0];
    const { obj, i, axis, sign, t } = hit;
    const [u, v] = [hit.p[(axis + 1) % 3], hit.p[(axis + 2) % 3]];
    const mat = obj.materials[obj.data[i] - 1];
    // Seams between blocks, with a lit bevel inside them.
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const seam = mat.plain ? 1 : edge < 0.045 ? 0.5 : edge < 0.1 ? 1.13 : 1;
    const shade = mat.plain
      ? 1
      : 0.92 + 0.16 * (((i * 2654435761) >>> 0) / 4294967296);
    if (mat.e) return mat.e.map((x) => x * (seam < 1 ? 0.72 : seam) * shade);
    const n = obj.normals[axis].map((x) => x * sign);
    faceLight(obj, i, axis, sign, u, v, E);
    const c = [0, 1, 2].map((k) => E[k] * mat.a[k] * seam * shade);
    if (mat.g && depth < 1 && seam >= 1) {
      const cos = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
      const f = mat.g * (0.25 + 0.75 * (1 - cos) ** 3);
      const p = [0, 1, 2].map((k) => o[k] + d[k] * t + n[k] * 1e-3);
      const r = look(
        p,
        [0, 1, 2].map((k) => d[k] + 2 * cos * n[k]),
        depth + 1
      );
      for (let k = 0; k < 3; k++) c[k] += r[k] * f;
    }
    return c;
  }
  return look;
}

/** Repeated box blur of one float plane: close enough to a gaussian glow. */
function blur(src, w, h, radius) {
  let a = src;
  for (let pass = 0; pass < 3; pass++)
    for (const [len, count, step, stride] of [
      [w, h, 3, w * 3],
      [h, w, w * 3, 3],
    ]) {
      const b = new Float32Array(a.length);
      for (let line = 0; line < count; line++)
        for (let k = 0; k < 3; k++) {
          const at = (i) =>
            line * stride + Math.min(len - 1, Math.max(0, i)) * step + k;
          let sum = 0;
          for (let i = -radius; i <= radius; i++)
            sum += i < 0 || i >= len ? 0 : a[at(i)];
          for (let i = 0; i < len; i++) {
            b[at(i)] = sum / (radius * 2 + 1);
            if (i + radius + 1 < len) sum += a[at(i + radius + 1)];
            if (i - radius >= 0) sum -= a[at(i - radius)];
          }
        }
      a = b;
    }
  return a;
}

async function draw(name, scene, { draft, out }) {
  const started = Date.now();
  const scale = draft ? 2 : 1;
  const [w, h] = (scene.size ?? [WIDTH, HEIGHT]).map((v) => v / scale);
  const look = renderer(scene, draft ? 36 : 400);
  const { from, at, fov } = scene.camera;
  const front = norm(at.map((v, k) => v - from[k]));
  const right = norm(cross(front, [0, 1, 0]));
  const up = cross(right, front);
  const reach = Math.tan((fov * Math.PI) / 360);
  const aa = draft ? 2 : 3;
  const hdr = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = [0, 0, 0];
      for (let s = 0; s < aa * aa; s++) {
        const sx =
          (((x + ((s % aa) + 0.5) / aa) / w) * 2 - 1) * reach * (w / h);
        const sy =
          (1 - ((y + (Math.floor(s / aa) + 0.5) / aa) / h) * 2) * reach;
        const d = norm(
          [0, 1, 2].map((k) => front[k] + right[k] * sx + up[k] * sy)
        );
        const seen = look(from, d, 0);
        // Tone each sample, so bright edges stay smooth.
        for (let k = 0; k < 3; k++) c[k] += Math.min(seen[k], 3);
      }
      for (let k = 0; k < 3; k++) hdr[(y * w + x) * 3 + k] = c[k] / (aa * aa);
    }

  // Glow: whatever is brighter than plain lit colour spills over its edges.
  const bright = new Float32Array(hdr.length);
  for (let i = 0; i < hdr.length; i += 3) {
    const max = Math.max(hdr[i], hdr[i + 1], hdr[i + 2]);
    const over = max > 0.7 ? (max - 0.7) / max : 0;
    for (let k = 0; k < 3; k++) bright[i + k] = hdr[i + k] * over;
  }
  const near = blur(bright, w, h, Math.round(w / 110));
  const wide = blur(bright, w, h, Math.round(w / 28));
  const px = Buffer.alloc(w * h * 3);
  const edgeFade = (v, side) => {
    const e = scene.fade?.[side] ?? 0.12;
    return e === 0 ? 1 : Math.min(1, v / e);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const f =
        edgeFade(x / w, "left") *
        edgeFade(1 - x / w, "right") *
        edgeFade(y / h, "top") *
        edgeFade(1 - y / h, "bottom");
      const soft = f * f * (3 - 2 * f);
      for (let k = 0; k < 3; k++) {
        const i = (y * w + x) * 3 + k;
        const v =
          (hdr[i] + near[i] * 0.6 + wide[i] * 0.9) * (scene.exposure ?? 1);
        const toned =
          v < 0.6 ? v : 0.6 + 0.4 * (1 - Math.exp(-(v - 0.6) / 0.4));
        px[i] = Math.min(
          255,
          Math.round(GROUND[k] + (255 - GROUND[k]) * linearToSrgb(toned * soft))
        );
      }
    }
  mkdirSync(out, { recursive: true });
  const file = join(out, `${name}.png`);
  await sharp(px, { raw: { width: w, height: h, channels: 3 } })
    .png({ palette: true, colours: 256, dither: 0.6, effort: 10 })
    .toFile(file);
  console.log(
    `${file}  ${Math.round(statSync(file).size / 1024)} KB  ${Math.round((Date.now() - started) / 1000)}s`
  );
}

// ── Materials ────────────────────────────────────────────────────────────

const GLASS = { a: colour("#1b2140", 0.9), g: 0.5 };
/** Light washes colour out, so blocks are painted deeper than they should look. */
const deep = (hex, k = 1) => {
  const c = colour(hex);
  const max = Math.max(...c);
  return c.map((v) => max * (v / max) ** 1.38 * k);
};
const lit = (hex, k = 1) => ({ a: deep(hex), e: deep(hex, k) });
const solid = (hex, k = 1) => ({ a: deep(hex, k), g: 0.12 });

// ── Bit, from src/components/landing/arcade/stage/bit.ts ─────────────────

const BIT = Object.fromEntries(
  Object.entries({
    cap: "#25d366",
    brim: "#0f7a38",
    skin: "#f8c493",
    shade: "#d98f5c",
    hoodie: "#2f7bff",
    hem: "#174fd0",
    zip: "#ffd21a",
    trousers: "#3b4963",
    white: "#e2e8f4",
    hair: "#2a1c1a",
    eye: "#0a0d16",
    mouth: "#6b2a20",
  }).map(([k, hex]) => [k, { a: colour(hex) }])
);
BIT.eye.plain = BIT.mouth.plain = true;
BIT.glint = { a: [1, 1, 1], e: [1, 1, 1], plain: true };

function box([x0, x1], [y0, y1], [z0, z1], paint) {
  const cells = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        cells.push([
          x,
          y,
          z,
          typeof paint === "function" ? paint(x, y, z) : paint,
        ]);
  return cells;
}

/** Bit standing with his feet at the origin of `place`. Pose angles in radians. */
function bit(
  place,
  {
    armL = [0, 0],
    armR = [0, 0],
    legL = 0,
    legR = 0,
    head = [0, 0, 0],
    open = false,
  } = {}
) {
  const base = mul(place, move(0, 0.5, 0));
  const part = (cells, pivot, turn) =>
    blocks(
      cells,
      chain(base, move(...pivot), turn, move(-pivot[0], -pivot[1], -pivot[2]))
    );
  const headTurn = chain(turnY(head[1]), turnX(head[0]), turnZ(head[2]));
  const headAt = chain(base, move(0, 8, 0), headTurn, move(0, -8, 0));
  const one = (x, y, z, sx, sy, sz, mat) =>
    blocks(
      [[0, 0, 0, mat]],
      chain(headAt, move(x, y + 8, z), size(sx, sy, sz))
    );
  const arm = (side, [x, z]) =>
    part(
      box(side > 0 ? [3, 4] : [-4, -3], [3, 7], [-1, 0], (_x, y) =>
        y === 3 ? BIT.skin : y === 4 ? BIT.hem : BIT.hoodie
      ),
      [3 * side, 7, -0.5],
      chain(turnZ(z * side), turnX(x))
    );
  const leg = (side, x) =>
    part(
      [
        ...box(side > 0 ? [1, 2] : [-2, -1], [1, 3], [-1, 0], BIT.trousers),
        ...box(side > 0 ? [1, 2] : [-2, -1], [0, 0], [-1, 1], BIT.white),
      ],
      [1.5 * side, 3.5, -0.5],
      turnX(x)
    );
  return [
    blocks(
      [
        ...box([-3, 3], [8, 11], [-3, 3], (x, y, z) =>
          (z < -1 && y > 8) || (Math.abs(x) === 3 && z < 1 && y > 9)
            ? BIT.hair
            : BIT.skin
        ),
        [0, 8, 3, BIT.shade],
      ],
      headAt
    ),
    blocks(
      [
        ...box([-3, 3], [12, 12], [-3, 3], BIT.brim),
        ...box([-3, 3], [13, 13], [-3, 3], BIT.cap),
        ...box([-2, 2], [14, 14], [-2, 2], BIT.cap),
        ...box([-3, 3], [12, 12], [4, 4], BIT.brim),
        ...box([-2, 2], [12, 12], [5, 5], BIT.brim),
        [0, 13, 3, BIT.white],
        [0, 15, 0, BIT.white],
      ],
      chain(headAt, move(0, 12, 0), size(1.05), move(0, -12, 0))
    ),
    ...[-2, 2].flatMap((x) => [
      one(x, 1.9, 3.42, 1.1, 1.5, 0.5, BIT.eye),
      one(x + 0.22, 2.3, 3.7, 0.36, 0.36, 0.1, BIT.glint),
    ]),
    one(0, 0.25, 3.42, open ? 1.9 : 1.5, open ? 0.95 : 0.5, 0.4, BIT.mouth),
    part(
      [
        ...box([-2, 2], [4, 7], [-2, 1], (x, y, z) =>
          z === 1 && x === 0 ? BIT.zip : y === 4 ? BIT.hem : BIT.hoodie
        ),
        ...box([-2, 2], [6, 7], [-3, -3], BIT.hem),
        [-1, 7, 2, BIT.hem],
        [1, 7, 2, BIT.hem],
      ],
      [0, 0, 0],
      move(0, 0, 0)
    ),
    arm(-1, armL),
    arm(1, armR),
    leg(-1, legL),
    leg(1, legR),
  ];
}

/** Both arms in the air. */
const CHEER = { armL: [-0.2, 2.2], armR: [-0.2, 2.2], open: true };

// ── Scenes ───────────────────────────────────────────────────────────────

/** Contribution squares as a field of dark blocks; some tops are lit. */
function field({
  x,
  z,
  colours,
  seed,
  keep = () => true,
  tall = 3,
  share = 0.2,
}) {
  const rnd = randomFrom(seed);
  const cells = [];
  const tops = colours.flatMap((hex) => [
    lit(hex, 0.95),
    lit(hex, 0.5),
    lit(hex, 0.22),
  ]);
  for (let i = x[0]; i <= x[1]; i++)
    for (let k = z[0]; k <= z[1]; k++) {
      const [r, on, pick] = [rnd(), rnd(), rnd()];
      const max = keep(i, k);
      if (!max) continue;
      const h = 1 + Math.floor(r * r * (max === true ? tall : max));
      for (let y = 0; y < h; y++)
        cells.push([
          i,
          y,
          k,
          y === h - 1 && on < share
            ? tops[Math.floor(pick * tops.length)]
            : GLASS,
        ]);
    }
  return cells;
}

const KEY = { to: [-0.8, 0.5, 0.95], soft: 0.25, colour: [1.35, 1.32, 1.28] };
/** Gets under the brim of Bit's cap, so his face is never in the dark. */
const LOW = { to: [-0.35, 0.12, 1], soft: 0.3, colour: [0.4, 0.38, 0.36] };
const rim = (hex, k = 0.9) => ({
  to: [0.8, 0.35, -0.7],
  soft: 0.3,
  colour: colour(hex, k),
});
const SKY = [0.09, 0.1, 0.16];

/** The profile card: a trophy as tall as a house, with Bit cheering at its foot. */
function trophy(tier) {
  const hex = TIERS[tier];
  // Bright metals get darker paint, or they burn out to a flat shape.
  const metal = solid(hex, METAL[tier]);
  const cells = [];
  // Radius of the cup at each height, bottom to top.
  const shape = [
    8, 8, 7, 4, 2.3, 2.3, 2.3, 4, 6, 7.4, 8.4, 9, 9.4, 9.5, 9.5, 9.5, 9.5, 9.5,
    9.5, 9.5, 10.6, 10.6,
  ];
  const R = 11;
  shape.forEach((r, y) => {
    for (let x = -R; x <= R; x++)
      for (let z = -R; z <= R; z++) {
        const d = Math.hypot(x, z);
        if (d > r) continue;
        const foot = y < 3;
        const wall = y < 14 || d > r - 1.6;
        if (wall)
          cells.push([
            x,
            y,
            z,
            foot ? (y === 1 ? lit(hex, 0.9) : GLASS) : metal,
          ]);
        // The cup is full of light.
        else if (y < 20) cells.push([x, y, z, FILL]);
      }
  });
  // Handles.
  for (const side of [-1, 1])
    for (const [x, y] of HANDLE)
      for (let z = -1; z <= 1; z++) cells.push([x * side, y, z, metal]);
  // A gem on the front from diamond up, and a crown star for legend.
  if (tier === "diamond" || tier === "legend") {
    ["..#..", ".###.", "#####", ".###.", "..#.."].forEach((row, r) =>
      [...row].forEach((c, i) => {
        if (c === "#") cells.push([i - 2, 17 - r, 10, GEM_LIGHT]);
      })
    );
  }
  const turn = -0.42;
  const world = [
    blocks(cells, chain(move(4, 3, -6), turnY(turn), size(1.18))),
    blocks(
      field({
        x: [-9, 11],
        z: [-9, 8],
        colours: [hex],
        seed: 11,
        tall: 2,
        share: 0.2,
        keep: (i, k) =>
          Math.hypot(i - 1, k + 1.5) < 4.2
            ? 1
            : Math.hypot(i, k) < 10.5
              ? i > 2 && k < 3
                ? 4
                : 2
              : 0,
      }),
      chain(size(3), move(0, 0.5, 0))
    ),
    ...bit(chain(move(-14, 6, 12), turnY(0.12), size(0.85)), CHEER),
  ];
  if (tier === "legend") {
    const star = [
      "...#...",
      "...#...",
      "..###..",
      "#######",
      ".#####.",
      "..###..",
      ".##.##.",
      ".#...#.",
    ];
    world.push(
      blocks(
        star.flatMap((row, r) =>
          [...row].flatMap((c, i) =>
            c === "#"
              ? [
                  [i - 3, 8 - r, 0, STAR],
                  [i - 3, 8 - r, 1, STAR],
                ]
              : []
          )
        ),
        chain(move(4, 31, -6), turnY(turn), size(1.18))
      )
    );
  }
  return {
    world,
    lamps: [KEY, LOW, rim(hex)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 26,
    camera:
      // Room for the star.
      tier === "legend"
        ? { from: [-10, 13, 62], at: [0, 19.4, 0], fov: 40 }
        : { from: [-10, 13, 62], at: [0, 17, 0], fov: 35 },
  };
}
/** The right handle, one ring two blocks thick. */
const HANDLE = [
  "xxxxx.",
  "xxxxxx",
  "....xx",
  "....xx",
  "....xx",
  "...xxx",
  "..xxx.",
  "xxxx..",
  "xxx...",
].flatMap((row, r) =>
  [...row].flatMap((c, i) => (c === "x" ? [[i + 9, 18 - r]] : []))
);
const METAL = {
  bronze: 0.9,
  silver: 0.72,
  gold: 0.85,
  platinum: 0.62,
  diamond: 0.85,
  legend: 0.82,
};
const FILL = lit("#fff3c8", 1.3);
const GEM_LIGHT = lit("#eef4ff", 1.25);
const STAR = lit("#ffd86b", 1.35);

const SCENES = Object.fromEntries(
  Object.keys(TIERS).map((t) => [t, () => trophy(t)])
);

/** The guest card: whose score is it? Bit looks up at a glowing question mark. */
SCENES.ask = () => {
  const mark = [
    "..#####..",
    ".#######.",
    "###...###",
    "###...###",
    "......###",
    ".....####",
    "....####.",
    "...###...",
    "...###...",
    ".........",
    "...###...",
    "...###...",
  ];
  const [face, side] = [lit(CYAN, 0.85), solid(CYAN, 0.8)];
  return {
    world: [
      blocks(
        mark.flatMap((row, r) =>
          [...row].flatMap((c, i) =>
            c === "#"
              ? [0, 1, 2].map((z) => [i - 4, 12 - r, z, z === 2 ? face : side])
              : []
          )
        ),
        chain(move(7, 1, -8), turnY(-0.38), size(2.75))
      ),
      blocks(
        field({
          x: [-9, 11],
          z: [-9, 8],
          colours: [CYAN],
          seed: 23,
          tall: 2,
          share: 0.16,
          keep: (i, k) =>
            Math.abs(i - 2) < 5 && Math.abs(k + 3) < 3
              ? 1
              : Math.hypot(i, k) < 10.5 && (i > 3 && k < 3 ? 3 : 2),
        }),
        chain(size(3), move(0, 0.5, 0))
      ),
      ...bit(chain(move(-13, 6, 9), turnY(0.6), size(0.95)), {
        armL: [0.1, 0.15],
        armR: [-2.5, 0.35],
        head: [-0.3, 0.25, 0],
      }),
    ],
    lamps: [KEY, LOW, rim(CYAN)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 26,
    camera: { from: [-10, 13, 62], at: [0, 17, 0], fov: 35 },
  };
};

/** A square stepped tower: dark blocks, each step's rim lit in its colour. */
function steps(half, levels, paint, seed) {
  const rnd = randomFrom(seed);
  const cells = [];
  for (let l = 0; l < levels; l++) {
    const r = half - l * 2;
    const [top, face, dark] = paint(l);
    for (let y = 0; y < 2; y++)
      for (let x = -r; x <= r; x++)
        for (let z = -r; z <= r; z++) {
          const out = Math.max(Math.abs(x), Math.abs(z));
          if (out < r - 2) continue;
          const roll = rnd();
          cells.push([
            x,
            l * 2 + y,
            z,
            y === 1 ? (roll < 0.62 ? top : face) : roll < 0.3 ? face : dark,
          ]);
        }
  }
  return cells;
}

/** The leaderboard's pyramid, Bronze at the foot to Legend, with Bit on top. */
SCENES.climb = () => {
  const order = Object.values(TIERS);
  return {
    world: [
      blocks(
        steps(
          13,
          6,
          (l) => [
            lit(order[l], 0.62),
            solid(order[l], 0.55),
            solid(order[l], 0.12),
          ],
          5
        ),
        chain(move(3, 0.8, -4), turnY(0.62), size(1.6))
      ),
      ...bit(chain(move(3, 20, -4), turnY(-0.12), size(0.86)), CHEER),
    ],
    lamps: [KEY, LOW, rim("#7a9dff", 0.5)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 30,
    fade: { right: 0.06, bottom: 0.08 },
    camera: { from: [-8, 31, 62], at: [3, 15.6, -2], fov: 38 },
  };
};

/** One fighter's tower for the duel card; a card mirrors the second one. */
const tower = (hex, seed) => () => ({
  world: [
    blocks(
      steps(
        15,
        7,
        () => [lit(hex, 0.75), solid(hex, 0.6), solid(hex, 0.16)],
        seed
      ),
      chain(move(0, 0.8, -4), turnY(0.7), size(1.75))
    ),
  ],
  lamps: [KEY, rim(hex, 0.6)],
  sky: SKY,
  centre: [0, 0],
  floorFade: 30,
  fade: { bottom: 0.1, left: 0.05, right: 0.05 },
  camera: { from: [-6, 34, 78], at: [0, 11, 0], fov: 46 },
});
SCENES["tower-cyan"] = tower(CYAN, 3);
SCENES["tower-orange"] = tower(ORANGE, 9);

/** Year in Code: Bit runs down a road of 365 squares, brighter on busy days. */
SCENES.year = () => {
  const rnd = randomFrom(41);
  const gold = [0.95, 0.55, 0.28, 0.12].map((k) => lit(TIERS.gold, k));
  const cells = [];
  for (let week = 0; week < 53; week++)
    for (let day = 0; day < 7; day++) {
      const busy = rnd() * (0.65 + 0.35 * Math.sin(week / 5));
      const h = 1 + Math.floor(busy * busy * 7 * (Math.abs(day - 3) / 3));
      const top =
        busy < 0.18 ? GLASS : gold[Math.max(0, 3 - Math.floor(busy * 4.6))];
      for (let y = 0; y < h; y++)
        cells.push([day - 3, y, -week, y === h - 1 ? top : GLASS]);
    }
  return {
    world: [
      blocks(
        cells,
        chain(move(2, 0, 20), turnY(-0.42), size(4), move(0, 0.5, 0))
      ),
      ...bit(chain(move(0.5, 4, 17), turnY(-0.2), size(1.25)), {
        armL: [-1.1, 0.35],
        armR: [1.0, 0.35],
        legL: 0.75,
        legR: -0.75,
        open: true,
      }),
    ],
    lamps: [KEY, rim(TIERS.gold)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 34,
    fade: { right: 0.06, bottom: 0.06 },
    camera: { from: [-12, 22, 62], at: [5, 12, 0], fov: 37 },
  };
};

/** The site's own card: Bit up close, cropped by the edge. */
SCENES.bit = () => ({
  world: [
    ...bit(chain(move(1.5, -7, 0), turnY(-0.3), size(2.35)), {
      armL: [-0.3, 2.15],
      armR: [-0.35, 0.5],
      head: [0.02, -0.05, 0.06],
      open: true,
    }),
    blocks(
      field({
        x: [-11, 11],
        z: [-14, 3],
        colours: [GREEN, CYAN, TIERS.gold, TIERS.legend],
        seed: 77,
        tall: 4,
        share: 0.34,
        keep: (i, k) => (Math.hypot(i, k) < 2.6 ? 0 : k < -4 ? 5 : 2),
      }),
      chain(size(3.4), move(0, 0.5, 0))
    ),
  ],
  lamps: [{ ...KEY, to: [-0.6, 0.7, 1] }, rim("#7a5cff", 1.4)],
  sky: SKY,
  centre: [0, 0],
  floorFade: 30,
  fade: { right: 0.05, bottom: 0.08 },
  camera: { from: [-8, 21, 62], at: [0, 14.5, 0], fov: 37 },
});

const HULL = { a: colour("#dfe6f5", 0.78), g: 0.15 };

/** Bit surfs a rocket over the squares. */
const rocket = (hex) => () => {
  const paint = solid(hex, 0.8);
  const [bright, dim] = [lit(hex, 0.9), lit(hex, 0.45)];
  // Along its own length: the nozzle at 0, the nose at 31.
  const radius = (y) =>
    y < 3 ? 3.4 : y < 21 ? 5.4 : [5, 4.6, 4.2, 3.7, 3.2, 2.6, 1.9, 1.2][y - 21];
  const cells = [];
  for (let y = 0; y < 29; y++) {
    const r = radius(y);
    for (let x = -6; x <= 6; x++)
      for (let z = -6; z <= 6; z++) {
        const d = Math.hypot(x, z);
        if (d > r || (d < r - 2 && y > 0 && y < 28)) continue;
        cells.push([
          x,
          y,
          z,
          y < 3
            ? GLASS
            : y >= 21
              ? paint
              : y === 5 || y === 6 || y === 19
                ? bright
                : HULL,
        ]);
      }
  }
  // A porthole on the side we see.
  ["..##..", ".#ww#.", "#wwww#", "#wwww#", ".#ww#.", "..##.."].forEach(
    (row, r) =>
      [...row].forEach((c, i) => {
        if (c !== ".")
          cells.push([i - 3, 16 - r, 6, c === "w" ? PORTHOLE : paint]);
      })
  );
  // Fins, one block thick, swept back past the nozzle.
  const fin = [
    "##",
    "###",
    "####",
    "#####",
    "#####",
    "#####",
    "####",
    "###",
    "##",
  ];
  for (const turn of [0, 1, 2, 3])
    fin.forEach((row, r) => {
      const y = 9 - r;
      for (let i = 0; i < row.length; i++) {
        const out = 5 + i + (r > 5 ? r - 5 : 0);
        for (const t of [0, 1])
          cells.push(
            turn % 2
              ? [t, y, turn === 1 ? out : -out, paint]
              : [turn ? -out : out, y, t, paint]
          );
      }
    });
  // The flame: white hot at the nozzle, then gold, then the card's colour.
  const rnd = randomFrom(19);
  const flame = [];
  for (let y = 0; y < 15; y++) {
    const r = (y < 4 ? 3 + y * 0.45 : 4.6 - (y - 4) * 0.34) + (rnd() - 0.5);
    for (let x = -5; x <= 5; x++)
      for (let z = -5; z <= 5; z++) {
        const d = Math.hypot(x, z);
        if (d > r || rnd() < y / 26) continue;
        flame.push([
          x,
          -1 - y,
          z,
          d < r * 0.45 && y < 8 ? FILL : y + d < 8 ? FLAME : bright,
        ]);
      }
  }
  const lean = chain(
    move(-9.5, 13.2, 0),
    turnZ(-0.95),
    turnY(0.32),
    size(1.02)
  );
  // Sparks shaken loose from the flame.
  const sparks = Array.from({ length: 12 }, () => [
    Math.round((rnd() - 0.5) * 16),
    -8 - Math.round(rnd() * 12),
    Math.round((rnd() - 0.5) * 12),
    rnd() < 0.5 ? FLAME : dim,
  ]);
  return {
    world: [
      blocks(cells, lean),
      blocks(flame, lean),
      blocks(sparks, lean),
      blocks(
        field({
          x: [-9, 11],
          z: [-10, 7],
          colours: [hex],
          seed: 31,
          tall: 2,
          share: 0.26,
          keep: (i, k) =>
            Math.hypot(i, k) < 11 ? (i > 0 && k < -3 ? 3 : 1) : 0,
        }),
        chain(size(3), move(0, 0.5, 0))
      ),
      ...bit(chain(move(-0.8, 26, 1), turnY(0.1), turnZ(0.1), size(0.9)), {
        armL: [-0.15, 1.5],
        armR: [-0.15, 1.75],
        legL: 0.32,
        legR: -0.32,
        head: [0, 0.12, -0.05],
        open: true,
      }),
    ],
    lamps: [KEY, LOW, rim(hex)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 26,
    camera: { from: [-8, 22, 66], at: [0.5, 20.5, 0], fov: 39 },
  };
};
const PORTHOLE = lit("#bdf4ff", 1);
const FLAME = lit("#ffb52e", 1.15);

/** A cabinet as tall as a house, mid-game, with Bit cheering beside it. */
const arcade = (hex) => () => {
  const [bright, mid, paint] = [lit(hex, 0.95), lit(hex, 0.4), solid(hex, 0.7)];
  const SCREEN = { a: colour("#05060c"), g: 0.25 };
  const cells = [];
  const W = 8;
  // How far forward the cabinet comes at each height, foot to marquee.
  const front = (y) =>
    y < 2
      ? 5
      : y < 11
        ? 4
        : y < 13
          ? 8
          : y < 14
            ? 6
            : y < 27
              ? 2
              : y < 32
                ? 6
                : 5;
  const invader = [
    "..#.....#..",
    "...#...#...",
    "..#######..",
    ".##.###.##.",
    "###########",
    "#.#######.#",
    "#.#.....#.#",
    "...##.##...",
  ];
  for (let y = 0; y < 33; y++)
    for (let x = -W; x <= W; x++)
      for (let z = -7; z <= front(y); z++) {
        const side = Math.abs(x) === W;
        const face = z === front(y);
        if (!side && !face && z > -7 && y > 0 && y < 32 && z < front(y) - 1)
          continue;
        let paintAs = GLASS;
        if (side) paintAs = z === front(y) || y === 32 ? bright : GLASS;
        else if (y >= 27 && y < 32 && face) paintAs = bright;
        else if (y >= 14 && y < 27 && face) {
          paintAs = SCREEN;
          const row = invader[25 - y];
          const c = row?.[x + 5];
          if (c === "#") paintAs = INVADER;
          // The ground line.
          else if (y === 14) paintAs = mid;
        } else if (y >= 3 && y < 10 && face) {
          // The coin door.
          const door = Math.abs(x) < 4;
          paintAs = door
            ? Math.abs(x) === 2 && y > 4 && y < 8
              ? FLAME
              : paint
            : GLASS;
        }
        cells.push([x, y, z, paintAs]);
      }
  // Two lives left, on the marquee.
  ["#.#...#.#", "###...###", ".#.....#."].forEach((row, r) =>
    [...row].forEach((c, i) => {
      if (c === "#") cells.push([i - 4, 30 - r, 7, SCREEN]);
    })
  );
  // Joystick and buttons.
  cells.push([-5, 13, 7, HULL], [-5, 14, 7, HULL]);
  cells.push(...box([-6, -4], [15, 17], [6, 8], RED_LIGHT));
  for (const x of [1, 3, 5]) cells.push([x, 13, 7, x === 3 ? FLAME : bright]);
  return {
    world: [
      blocks(cells, chain(move(6.5, 3, -6), turnY(-0.5), size(1.02))),
      blocks(
        field({
          x: [-9, 11],
          z: [-9, 8],
          colours: [hex],
          seed: 57,
          tall: 2,
          share: 0.3,
          keep: (i, k) =>
            Math.hypot(i - 2, k + 1.5) < 4.4
              ? 1
              : Math.hypot(i, k) < 10.5
                ? i > 3 && k < 3
                  ? 3
                  : 2
                : 0,
        }),
        chain(size(3), move(0, 0.5, 0))
      ),
      ...bit(chain(move(-13.5, 6, 10), turnY(0.3), size(0.9)), CHEER),
    ],
    lamps: [KEY, LOW, rim(hex)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 26,
    camera: { from: [-10, 15, 64], at: [0.5, 18, 0], fov: 36 },
  };
};
const INVADER = lit("#f4fbff", 1.05);
const RED_LIGHT = solid("#ff3b52", 0.95);

for (const [tint, hex] of Object.entries({ ...TIERS, ...ACCENTS })) {
  SCENES[`rocket-${tint}`] = rocket(hex);
  SCENES[`arcade-${tint}`] = arcade(hex);
}

// ── Run ──────────────────────────────────────────────────────────────────

/** The guest card is an ordinary share card, saved to a file. */
async function guestCard() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  // Vite comes with vitest; it reads the card's TypeScript.
  const require = createRequire(import.meta.url);
  const vite = createRequire(require.resolve("vitest/package.json"));
  const { createServer } = await import(pathToFileURL(vite.resolve("vite")));
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
    css: { postcss: {} },
    resolve: {
      alias: {
        "@": join(root, "src"),
        "server-only": join(root, "node_modules/server-only/empty.js"),
      },
    },
    ssr: { external: ["next"] },
  });
  try {
    const { shareCardResponse } = await server.ssrLoadModule(
      "/src/lib/og/card-response.tsx"
    );
    const card = await shareCardResponse({ state: "guest" });
    const file = join(root, "public/og/whats-this-devs-score.png");
    await sharp(Buffer.from(await card.arrayBuffer()))
      .png({ palette: true, colours: 256, dither: 0.6, effort: 10 })
      .toFile(file);
    console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
  } finally {
    await server.close();
  }
}

async function thumbs() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  mkdirSync(join(root, "public/og/thumb"), { recursive: true });
  const names = Object.keys(SCENES).filter(
    (name) => name in TIERS || /^(climb$|rocket-|arcade-)/.test(name)
  );
  for (const name of names)
    await sharp(join(root, "public/og/art", `${name}.png`))
      .resize(400)
      .webp({ quality: 78 })
      .toFile(join(root, "public/og/thumb", `${name}.webp`));
}

export {
  BIT,
  CHEER,
  CYAN,
  GLASS,
  GREEN,
  KEY,
  LOW,
  SKY,
  TIERS,
  bit,
  blocks,
  chain,
  draw,
  field,
  lit,
  move,
  rim,
  size,
  solid,
  turnX,
  turnY,
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  if (args.includes("--thumbs")) {
    await thumbs();
    process.exit(0);
  }
  if (args.includes("--guest-card")) {
    await guestCard();
    process.exit(0);
  }
  const outAt = args.indexOf("--out");
  const out =
    outAt >= 0
      ? resolve(args.splice(outAt, 2)[1])
      : join(
          dirname(fileURLToPath(import.meta.url)),
          "..",
          "public",
          "og",
          "art"
        );
  const draft = args.includes("--draft");
  const names = args.filter((a) => !a.startsWith("--"));
  for (const name of names.length ? names : Object.keys(SCENES)) {
    if (!SCENES[name]) throw new Error(`No picture called ${name}`);
    await draw(name, SCENES[name](), { draft, out });
  }
}
