import * as THREE from "three";
import type { StagePlayer } from "../stagePlayers";

const MEDALS = ["#ffc52e", "#cdd8ee", "#f0883e"];
/** Avatars are redrawn this many pixels wide, so faces look built of blocks. */
const FACE = 28;

function box(
  parent: THREE.Object3D,
  size: [number, number, number],
  at: [number, number, number],
  material: THREE.Material | THREE.Material[]
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
}

/** A sign with the place, the name and the score, always facing the camera. */
function createSign(
  { username, value }: StagePlayer,
  place: number,
  font: string
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const name = username.length > 12 ? `${username.slice(0, 11)}…` : username;
  const text = `${place}  ${name.toUpperCase()}  ${value}`;
  ctx.font = `104px ${font}`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 64;
  canvas.height = 128;
  ctx.fillStyle = MEDALS[place - 1];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#05060c";
  ctx.font = `104px ${font}`;
  ctx.fillText(text, 32, 98);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, depthTest: false })
  );
  // Keeps the medal colours solid after tone mapping.
  sprite.material.color.setScalar(1.35);
  sprite.renderOrder = 5;
  return { sprite, ratio: canvas.width / canvas.height, map };
}

/** One of the top three: a block figure in medal colour with their avatar. */
export function createPlayer(player: StagePlayer, place: number, font: string) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const suit = new THREE.MeshStandardMaterial({
    color: MEDALS[place - 1],
    roughness: 0.45,
  });
  const dark = new THREE.MeshStandardMaterial({ color: "#1a2036" });
  box(body, [0.62, 0.7, 0.62], [-0.42, 0.35, 0], dark);
  box(body, [0.62, 0.7, 0.62], [0.42, 0.35, 0], dark);
  box(body, [1.5, 1.3, 0.9], [0, 1.35, 0], suit);
  const arm = (side: number) => {
    const joint = new THREE.Group();
    joint.position.set(side * 1, 1.95, 0);
    box(joint, [0.46, 1.25, 0.6], [0, -0.55, 0], suit);
    body.add(joint);
    return joint;
  };
  const arms = [arm(-1), arm(1)];

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = FACE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = MEDALS[place - 1];
  ctx.fillRect(0, 0, FACE, FACE);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => {
    ctx.drawImage(image, 0, 0, FACE, FACE);
    map.needsUpdate = true;
  };
  image.src = player.avatarUrl;
  // Lit from inside a little, so a face is never in the dark.
  const face = new THREE.MeshStandardMaterial({
    map,
    emissive: "#ffffff",
    emissiveMap: map,
    emissiveIntensity: 0.18,
    roughness: 0.6,
  });
  const head = box(
    body,
    [2.3, 2.3, 2.3],
    [0, 3.2, 0],
    [face, face, dark, dark, face, face]
  );

  if (place === 1) {
    const gold = new THREE.MeshStandardMaterial({
      color: "#ffd23d",
      emissive: "#ffae00",
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    for (let side = 0; side < 4; side++) {
      const wall = new THREE.Group();
      wall.rotation.y = (side * Math.PI) / 2;
      box(wall, [2.5, 0.45, 0.28], [0, 1.4, 1.12], gold);
      for (const x of [-1.11, 0, 1.11])
        box(
          wall,
          [0.34, x ? 0.55 : 0.8, 0.28],
          [x, x ? 1.8 : 1.95, 1.12],
          gold
        );
      head.add(wall);
    }
  }

  const sign = createSign(player, place, font);
  root.add(sign.sprite);

  return {
    root,
    /** `signHeight` in the figure's own units; it is about 5 tall. */
    update(t: number, yaw: number, signHeight: number, cheer: number) {
      body.rotation.y = yaw + Math.sin(t * 0.7 + place) * 0.22;
      const bounce = Math.abs(Math.sin(t * 2.2 + place * 1.3));
      body.position.y = bounce * 0.12 + cheer * 1.1;
      arms[0].rotation.z = -0.15 - cheer * 2.5;
      arms[1].rotation.z =
        0.15 + (place === 1 ? 2.3 + Math.sin(t * 5) * 0.3 : cheer * 2.5);
      sign.sprite.scale.set(signHeight * sign.ratio, signHeight, 1);
      sign.sprite.position.y = (place === 1 ? 6 : 5) + signHeight / 2;
    },
    dispose() {
      image.onload = null;
      root.removeFromParent();
      map.dispose();
      sign.map.dispose();
      sign.sprite.material.dispose();
      root.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        part.geometry.dispose();
        [part.material].flat().forEach((m: THREE.Material) => m.dispose());
      });
    },
  };
}
