/**
 * Lights the rendered towers in the browser. Each picture holds three lights in
 * its red, green and blue; the shader colours them and adds them up, so every
 * block can be lit on its own. The right tower is the left one mirrored.
 */

/** How bright everything should be. 1 is lit. */
export interface Lamps {
  /** The eight rounds from the top, then the portrait. */
  left: number[];
  right: number[];
  /** The eclipse in the colour of the left player, and of the right one. */
  sun: [number, number];
}

export interface TowerLight {
  /** Turns the lights to this, with a flash on whatever comes on. */
  set(lamps: Lamps): void;
  /** Pauses while nobody can see it. */
  run(on: boolean): void;
  /** Frees the graphics card. */
  stop(): void;
}

/** The colours of the two sides. The same as in duel.module.css. */
const SIDES = ["#ff8f33", "#5f9bff"];

const PEAK = 4;

const linear = (hex: string) =>
  [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

const NIGHT = linear("#080f2b");

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D a, b, c, d, g;
uniform vec3 left[3], right[3], side[2], night;
uniform vec2 sun;
uniform float dusk;
in vec2 uv;
out vec4 color;

vec3 light(sampler2D t, vec2 at) {
  vec3 s = texture(t, at).rgb;
  return s * s * ${PEAK.toFixed(1)};
}
// The three glows are one below the other in one picture.
vec3 glow(float row, vec2 at) {
  return light(g, vec2(at.x, (row + clamp(at.y, 0.01, 0.99)) / 3.0));
}
float tower(vec3 lamps[3], vec2 at) {
  return dot(light(a, at) + glow(0.0, at) * 0.5, lamps[0])
       + dot(light(b, at) + glow(1.0, at) * 0.5, lamps[1])
       + dot(light(c, at) + glow(2.0, at) * 0.5, lamps[2]);
}

void main() {
  vec2 flip = vec2(1.0 - uv.x, uv.y);
  vec3 rest = light(d, uv);
  vec3 x = night;
  x += side[0] * (tower(left, uv) + rest.r * sun.x);
  x += side[1] * (tower(right, flip) + light(d, flip).r * sun.y);
  x += (vec3(0.36, 0.5, 1.0) * rest.g * 0.07 + vec3(0.5, 0.55, 1.0) * rest.b * 0.05) * dusk;

  vec3 y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  y = pow(clamp(y, 0.0, 1.0), vec3(1.0 / 2.2));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color = vec4(y + (grain - 0.5) * 0.012, 1.0);
}`;

const picture = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
};

export async function lightTowers(
  canvas: HTMLCanvasElement,
  view: "wide" | "tall",
  calm: boolean
): Promise<TowerLight> {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!gl) throw new Error("no WebGL 2");
  const names = ["a", "b", "c", "d", "g"];
  const images = await Promise.all(
    names.map((name) => picture(`/assets/duel/towers/${view}-${name}.avif`))
  );
  const { width, height } = images[0];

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
    )
      throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  images.forEach((image, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      names[unit] === "g" ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(at(names[unit]), unit);
    image.close();
  });
  gl.uniform3fv(at("side"), SIDES.flatMap(linear));
  gl.uniform3fv(at("night"), NIGHT);
  const spots = {
    left: at("left"),
    right: at("right"),
    sun: at("sun"),
    dusk: at("dusk"),
  };

  // Nine lamps on the left, nine on the right, then the two of the eclipse.
  const now = new Array<number>(20).fill(0);
  const flash = new Array<number>(20).fill(0);
  let goal = [...now];
  let dusk = calm ? 1 : 0;

  const draw = (time: number) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    // The corona is never quite still.
    const breath = calm ? 1 : 1 + 0.06 * Math.sin(time / 1700);
    const v = now.map((n, i) => (n + flash[i]) * (i < 18 ? 1 : breath));
    gl.uniform3fv(spots.left, v.slice(0, 9));
    gl.uniform3fv(spots.right, v.slice(9, 18));
    gl.uniform2fv(spots.sun, v.slice(18));
    gl.uniform1f(spots.dusk, dusk);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let frame = 0;
  let before = performance.now();
  const tick = (time: number) => {
    const dt = Math.max(0, Math.min(0.05, (time - before) / 1000));
    before = time;
    const near = (from: number, to: number, speed: number) =>
      calm ? to : from + (to - from) * (1 - Math.exp(-dt * speed));
    goal.forEach((to, i) => {
      now[i] = near(now[i], to, i < 18 ? 9 : 2.2);
      flash[i] = near(flash[i], 0, 4.5);
    });
    dusk = near(dusk, 1, 2.4);
    draw(time);
    // Without motion one picture is enough, until something changes.
    frame = calm ? 0 : requestAnimationFrame(tick);
  };
  const wake = () => {
    if (frame || gl.isContextLost()) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const watcher = new ResizeObserver(() => {
    const w = Math.min(
      width,
      Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio))
    );
    if (!w) return;
    canvas.width = w;
    canvas.height = Math.round((w * height) / width);
    draw(performance.now());
  });
  watcher.observe(canvas);

  return {
    set({ left, right, sun }) {
      const next = [...left, ...right, ...sun];
      if (!calm)
        next.forEach((to, i) => {
          if (i < 18 && to - goal[i] > 0.3) flash[i] = 0.9;
        });
      goal = next;
      wake();
    },
    run(on) {
      if (on) return wake();
      cancelAnimationFrame(frame);
      frame = 0;
    },
    stop() {
      watcher.disconnect();
      cancelAnimationFrame(frame);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
