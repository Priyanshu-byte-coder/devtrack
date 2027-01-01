import * as THREE from "three";

const PIXELS = 128;

/** A band of running text round a square tower: dark ink on solid colour. */
export function createBand(
  size: number,
  height: number,
  color: string,
  font: string
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  // Four walls; uv.x runs on from one to the next, in units of the height.
  const geometry = new THREE.BufferGeometry();
  const half = size / 2;
  const corners = [
    [-half, half],
    [half, half],
    [half, -half],
    [-half, -half],
    [-half, half],
  ];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let wall = 0; wall < 4; wall++) {
    [wall, wall + 1].forEach((corner) => {
      const [x, z] = corners[corner];
      position.push(x, -height / 2, z, x, height / 2, z);
      uv.push((corner * size) / height, 0, (corner * size) / height, 1);
    });
    const a = wall * 4;
    index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3)
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geometry, material);

  let written = "";
  let lit = 0;
  return {
    mesh,
    write(text: string) {
      if (text === written) return;
      written = text;
      const line = `${text.toUpperCase()}   +   `;
      const face = `${PIXELS * 0.96}px ${font}`;
      ctx.font = face;
      canvas.width = Math.min(4096, Math.ceil(ctx.measureText(line).width));
      canvas.height = PIXELS;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, PIXELS);
      ctx.fillStyle = "#04060d";
      ctx.fillRect(0, 8, canvas.width, 5);
      ctx.fillRect(0, PIXELS - 13, canvas.width, 5);
      ctx.font = face;
      ctx.fillText(line, 0, PIXELS * 0.8, canvas.width);
      texture.repeat.set(PIXELS / canvas.width, 1);
      // A texture can't change size once it's on the GPU.
      texture.dispose();
      texture.needsUpdate = true;
    },
    update(t: number, dt: number, brightness: number, age: number) {
      lit += (brightness - lit) * (1 - Math.exp(-6 * dt));
      material.color.setScalar(lit * Math.min(1, Math.max(0, age - 0.6) * 3));
      texture.offset.x = (t * 0.09) % 1;
    },
    dispose: () => texture.dispose(),
  };
}
