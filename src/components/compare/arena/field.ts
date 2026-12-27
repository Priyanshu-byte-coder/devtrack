/**
 * Lights the rendered field of pillars in the browser. The pictures hold one
 * light each, without colour; the shader tints and adds them up, so tiers can
 * be switched on and off and any single pillar can be lit.
 */
import { GLOW, LIGHTS, NIGHT, PEAK } from "./light";
import { clamp } from "./motion";

export interface Field {
  /** How bright each of LIGHTS should become, by name. The rest go to `rest`. */
  light(power: Record<string, number>, rest?: number): void;
  /** Lights one pillar and dims the others, or none for -1. */
  pick(index: number): void;
  /** The pillar at a place in the picture (0 to 1), or -1. */
  at(x: number, y: number): number;
  /** Turns the view a little: -1 to 1 each way. */
  look(x: number, y: number): void;
  /** Draws more finely, for when the view is moved in close. */
  fine(on: boolean): void;
  /** Starts from the dark and switches the lights on, lowest tier first. */
  start(): void;
  /** Frees the graphics card. */
  stop(): void;
}

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D a, b, c, id, ga, gb, gc;
uniform vec3 tint[8];
uniform vec3 night;
uniform vec2 turn;
uniform vec4 picked[2];   // red and green of the id, how lit, which tier
uniform float dim;
in vec2 uv;
out vec4 color;

vec3 light(vec3 s) { return s * s * ${PEAK.toFixed(1)}; }
vec3 glow(vec3 s) { return s * s * ${GLOW.toFixed(1)}; }

vec3 add(vec3 x, vec3 y, vec3 z) {
  return tint[0] * x.r + tint[1] * x.g + tint[2] * x.b
       + tint[3] * y.r + tint[4] * y.g + tint[5] * y.b + tint[6] * z.r;
}

// A smooth look at a small picture: four reads, weighted as sixteen.
vec3 soft(sampler2D t, vec2 at) {
  vec2 size = vec2(textureSize(t, 0));
  vec2 p = at * size - 0.5, f = fract(p);
  p -= f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (p - 0.5 + w1 / g0) / size, h1 = (p + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * texture(t, h0).rgb + g1.x * texture(t, vec2(h1.x, h0.y)).rgb)
       + g1.y * (g0.x * texture(t, vec2(h0.x, h1.y)).rgb + g1.x * texture(t, h1).rgb);
}

// How much of this pixel is one pillar, and how much of that is its top.
float mine(vec2 at, vec2 code, out float top) {
  vec2 p = at * vec2(textureSize(id, 0)) - 0.5, f = smoothstep(0.0, 1.0, fract(p));
  float n = 0.0;
  top = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec3 s = texelFetch(id, ivec2(floor(p)) + o, 0).rgb;
    float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
    float same = step(distance(s.rg, code), 0.001) * w;
    n += same;
    top += same * s.b;
  }
  return n;
}

void main() {
  // Near things move further than far ones.
  vec2 at = uv;
  at = uv + turn * (texture(c, at).b - 0.5);
  at = uv + turn * (texture(c, at).b - 0.5);

  vec3 last = texture(c, at).rgb;
  vec3 third = light(last);
  vec3 lit = add(light(texture(a, at).rgb), light(texture(b, at).rgb), third);
  float shape = third.g * smoothstep(0.0, 0.2, last.b);
  lit += tint[7] * shape;

  lit += add(glow(soft(ga, at)), glow(soft(gb, at)), glow(soft(gc, at)));

  float chosen = 0.0;
  vec3 extra = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float top;
    float n = mine(at, picked[i].xy, top) * picked[i].z;
    vec3 hue = tint[int(picked[i].w)] / max(0.001, max(tint[int(picked[i].w)].r, max(tint[int(picked[i].w)].g, tint[int(picked[i].w)].b)));
    extra += n * mix(hue * (shape * 5.0 + 0.10), hue * 1.6 + 0.5, top / max(n, 0.001) * picked[i].z);
    chosen = max(chosen, n);
  }
  lit = lit * mix(1.0, 0.3, dim * (1.0 - chosen)) + extra;

  vec3 x = lit + night;
  vec3 y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  y = pow(clamp(y, 0.0, 1.0), vec3(1.0 / 2.2));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color = vec4(y + (grain - 0.5) * 0.014, 1.0);
}`;

const FILES = [
  "a.avif",
  "b.avif",
  "c.avif",
  "id.webp",
  "ga.avif",
  "gb.avif",
  "gc.avif",
];

const picture = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
};

/** Which light belongs to a player: first place has the crown's. */
type TierOf = (index: number) => number;

export async function lightField(
  canvas: HTMLCanvasElement,
  view: "wide" | "tall",
  tierOf: TierOf,
  calm: () => boolean
): Promise<Field> {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("no WebGL 2");
  const images = await Promise.all(
    FILES.map((name) => picture(`/assets/duel/${view}-${name}`))
  );
  const { width, height } = images[0];

  // The id picture is also read here, to know what the pointer is on.
  const sheet = new OffscreenCanvas(width, height);
  const pen = sheet.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(images[3], 0, 0);
  const ids = pen.getImageData(0, 0, width, height).data;

  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (
      !gl.getShaderParameter(shader, gl.COMPILE_STATUS) &&
      !gl.isContextLost()
    ) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const place = (name: string) => gl.getUniformLocation(program, name);
  const spots = {
    tint: place("tint"),
    turn: place("turn"),
    picked: place("picked"),
    dim: place("dim"),
  };

  images.forEach((image, unit) => {
    const exact = unit === 3;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    if (!exact) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      exact ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR
    );
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      exact ? gl.NEAREST : gl.LINEAR
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(place(FILES[unit].split(".")[0]), unit);
    image.close();
  });
  gl.uniform3fv(place("night"), NIGHT);

  const power = LIGHTS.map(() => 0);
  const goal = LIGHTS.map(() => 1);
  /** When each light may start to change, for switching on one by one. */
  const wait = LIGHTS.map(() => 0);
  const turn = [0, 0];
  const wish = [0, 0];
  const picks = [
    { index: -1, power: 0 },
    { index: -1, power: 0 },
  ];
  let dim = 0;
  let frame = 0;
  let before = 0;

  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform3fv(
      spots.tint,
      LIGHTS.flatMap((l, i) => l.color.map((v) => v * l.power * power[i]))
    );
    gl.uniform2f(spots.turn, turn[0], turn[1]);
    gl.uniform1f(spots.dim, dim);
    gl.uniform4fv(
      spots.picked,
      picks.flatMap(({ index, power: p }) => {
        const code = index + 1;
        return index < 0
          ? [-1, -1, 0, 0]
          : [(code >> 8) / 255, (code & 255) / 255, p, tierOf(index)];
      })
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - before) / 1000 || 0.016);
    before = now;
    let busy = false;
    const near = (from: number, to: number, speed: number) => {
      const next = calm()
        ? to
        : from + (to - from) * (1 - Math.exp(-dt * speed));
      if (Math.abs(next - to) < 0.0004) return to;
      busy = true;
      return next;
    };
    power.forEach((p, i) => {
      if (now < wait[i] && !calm()) busy = true;
      else power[i] = near(p, goal[i], wait[i] ? 3.4 : 9);
    });
    turn[0] = near(turn[0], wish[0], 5);
    turn[1] = near(turn[1], wish[1], 5);
    picks[0].power = near(picks[0].power, picks[0].index < 0 ? 0 : 1, 16);
    picks[1].power = near(picks[1].power, 0, 12);
    dim = near(dim, picks[0].index < 0 ? 0 : 1, 9);
    draw();
    canvas.dispatchEvent(new CustomEvent("turn", { detail: turn }));
    frame = busy ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame || gl.isContextLost()) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };

  let close = 1;
  const fit = () => {
    const w = Math.min(
      width,
      Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio) * close)
    );
    if (!w) return;
    canvas.width = w;
    canvas.height = Math.round((w * height) / width);
    draw();
  };
  const watcher = new ResizeObserver(fit);
  watcher.observe(canvas);

  return {
    light(powers, rest = 1) {
      LIGHTS.forEach((l, i) => {
        goal[i] = powers[l.name] ?? rest;
        wait[i] = 0;
      });
      wake();
    },
    pick(index) {
      if (index === picks[0].index) return;
      if (picks[0].index >= 0) picks[1] = { ...picks[0] };
      picks[0] = { index, power: 0 };
      wake();
    },
    at(x, y) {
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return -1;
      const i = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
      return ids[i] * 256 + ids[i + 1] - 1;
    },
    look(x, y) {
      wish[0] = clamp(x, -1, 1) * 0.011;
      wish[1] = clamp(y, -1, 1) * 0.007;
      wake();
    },
    fine(on) {
      close = on ? 2 : 1;
      fit();
    },
    start() {
      const now = performance.now();
      LIGHTS.forEach((l, i) => {
        power[i] = 0;
        goal[i] = 1;
        wait[i] = now + (l.name === "ambient" ? 1 : 250 + i * 260);
      });
      wake();
    },
    stop() {
      watcher.disconnect();
      cancelAnimationFrame(frame);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
