import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";

export interface GlobeCountry {
  /** Two-letter code. */
  code: string;
  /** Players there. */
  count: number;
}

/** Land on Earth, one character per 5 degrees, from the north pole down. */
const LAND = `
........................................................................
.........................#####..........................................
..............#######.##########........................#...............
............#########...########..................###############.......
...################.###..#####.........#####.###########################
...###############........##.........###.###############################
....#....#########..###...............#..########################..##...
..........##############...........#.###########################........
...........############............#############################........
...........###########............###.####..##.################.#.......
............#########.............##......##################.#.#........
.............#######..............#####....#################............
.............####.................##########################............
..............###................###############..#########.............
................###..............##############...###..###..............
..................##.............#############.....#....##..#...........
....................#####........#############..........#...............
....................######............#######.............##............
....................#######...........######............#.#.#..#........
....................#########.........######....................#.......
.....................#######..........######..................#.........
......................######..........######.#..............#####.......
......................######...........####..#.............#######......
......................####.............####................########.....
......................####.............###.................#######......
.....................####.......................................##....#.
.....................##.................................................
.....................##.................................................
.....................#..................................................
........................................................................
........................................................................
.......................#...................######################.......
.....................####.....##########################################
.#######################################################################
########################################################################
########################################################################
`
  .trim()
  .split("\n");

/** Latitude and longitude of every country: its middle or its main city. */
const COUNTRIES = `
AD42,2 AE25,55 AF35,69 AG17,-62 AI18,-63 AL41,20 AM40,44 AO-9,13 AQ-78,167
AR-35,-65 AS-14,-171 AT48,16 AU-25,134 AW12,-70 AX60,20 AZ40,50 BA44,18
BB13,-60 BD24,90 BE51,4 BF12,-2 BG43,23 BH26,51 BI-3,29 BJ6,3 BL18,-63
BM32,-65 BN5,115 BO-16,-68 BQ12,-68 BR-12,-50 BS25,-77 BT27,90 BW-25,26
BY54,28 BZ18,-88 CA54,-100 CC-12,97 CD-3,23 CF4,19 CG-4,15 CH47,9 CI5,-4
CK-21,-160 CL-30,-71 CM4,10 CN33,108 CO5,-74 CR10,-84 CU23,-82 CV15,-24
CW12,-69 CX-10,106 CY35,33 CZ50,14 DE51,10 DJ12,43 DK56,13 DM15,-61
DO18,-70 DZ28,3 EC-2,-80 EE59,25 EG26,30 EH27,-13 ER15,39 ES40,-4 ET9,39
FI60,25 FJ-18,178 FK-52,-58 FM7,152 FO62,-7 FR47,2 GA0,9 GB53,-2 GD12,-62
GE42,45 GF5,-52 GG49,-3 GH6,0 GI36,-5 GL64,-52 GM13,-17 GN10,-14 GP16,-62
GQ4,9 GR38,24 GS-54,-37 GT15,-91 GU13,145 GW12,-16 GY7,-58 HK22,114
HN14,-87 HR46,16 HT19,-72 HU48,19 ID-3,113 IE53,-6 IL32,35 IM54,-4 IN22,79
IO-7,72 IQ33,44 IR32,54 IS64,-22 IT43,12 JE49,-2 JM18,-77 JO32,36 JP36,138
KE-1,37 KG43,75 KH12,105 KI1,173 KM-12,43 KN17,-63 KP39,126 KR38,127
KW29,48 KY19,-81 KZ48,67 LA18,103 LB34,36 LC14,-61 LI47,10 LK7,80 LR6,-11
LS-29,28 LT55,25 LU50,6 LV57,24 LY33,13 MA34,-8 MC44,7 MD47,29 ME42,19
MF18,-63 MG-19,48 MH7,171 MK42,21 ML13,-8 MM17,96 MN46,104 MO22,114
MP15,146 MQ15,-61 MR18,-16 MS17,-62 MT36,15 MU-20,58 MV4,74 MW-16,35
MX23,-102 MY4,102 MZ-26,33 NA-23,17 NC-22,166 NE14,2 NF-29,168 NG9,8
NI12,-86 NL52,5 NO60,11 NP28,85 NR-1,167 NU-19,-170 NZ-41,174 OM24,59
PA9,-80 PE-12,-77 PF-18,-150 PG-10,147 PH13,122 PK30,69 PL52,21 PM47,-56
PN-25,-130 PR18,-66 PS32,34 PT40,-8 PW7,134 PY-25,-58 QA25,52 RE-21,55
RO44,26 RS45,20 RU56,45 RW-2,30 SA24,45 SB-10,160 SC-5,55 SD16,33 SE59,18
SG1,104 SH-16,-6 SI46,15 SJ78,16 SK48,17 SL8,-13 SM44,12 SN15,-17 SO2,45
SR6,-55 SS5,32 ST0,7 SV14,-89 SX18,-63 SY34,36 SZ-26,31 TC21,-71 TD12,15
TF-49,70 TG6,1 TH15,101 TJ39,69 TK-9,-171 TL-9,126 TM38,58 TN37,10
TO-21,-175 TR39,35 TT11,-62 TV-9,179 TW25,122 TZ-7,39 UA49,32 UG0,32
UM28,-177 US39,-98 UY-35,-56 UZ40,67 VA42,12 VC13,-61 VE10,-67 VG18,-65
VI18,-65 VN16,107 VU-18,168 WF-13,-176 WS-14,-172 YE13,45 YT-13,45
ZA-29,24 ZM-15,28 ZW-18,31
`;

const TILT = 0.38;
/** Most towers at once; the list comes sorted, most players first. */
const MAX_TOWERS = 60;
const OCEAN = "#1c4fe0";
const GRASS = ["#2fdc6c", "#25c25c", "#5be584"];
const SAND = "#f0b647";
const ICE = "#dfe8ff";
const TOWER = ["#ffbe2e", "#ff4f6d", "#22d8ff"];

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const RAD = Math.PI / 180;

const isLand = (lat: number, lon: number) =>
  LAND[Math.min(35, Math.floor((90 - lat) / 5))][
    Math.min(71, Math.floor((lon + 180) / 5))
  ] === "#";

/** Sahara and Arabia, the Australian outback. */
const isDry = (lat: number, lon: number) =>
  (lat > 14 && lat < 33 && lon > -18 && lon < 58) ||
  (lat < -18 && lat > -31 && lon > 118 && lon < 142);

function locate(code: string) {
  const match = COUNTRIES.match(new RegExp(`\\b${code}(-?\\d+),(-?\\d+)`));
  return match && { lat: Number(match[1]) * RAD, lon: Number(match[2]) * RAD };
}

/**
 * Top places' object: Earth in blocks, with a tower of light on every country
 * that has players, taller for more of them. Bit jogs on top as it turns; a
 * click gives it a spin.
 */
export const createGlobe: CreateProp<GlobeCountry[]> = (
  { random, light, reduced, onClick },
  countries
) => {
  const R = light ? 9 : 11;
  const object = new THREE.Group();
  const tilted = new THREE.Group();
  const globe = new THREE.Group();
  tilted.rotation.set(0.32, 0, -TILT);
  object.add(tilted);
  tilted.add(globe);

  // Land stands one block above the sea.
  const kindAt = (x: number, y: number, z: number) => {
    const d = Math.hypot(x, y, z);
    if (d <= R + 0.4) return "core";
    if (d > R + 1.4) return null;
    const lat = Math.asin(y / d) / RAD;
    return isLand(lat, Math.atan2(x, z) / RAD) ? "land" : null;
  };
  const cells: Array<{ x: number; y: number; z: number; color: string }> = [];
  const edge = R + 2;
  for (let x = -edge; x <= edge; x++)
    for (let y = -edge; y <= edge; y++)
      for (let z = -edge; z <= edge; z++) {
        const kind = kindAt(x, y, z);
        const hidden =
          kindAt(x + 1, y, z) &&
          kindAt(x - 1, y, z) &&
          kindAt(x, y + 1, z) &&
          kindAt(x, y - 1, z) &&
          kindAt(x, y, z + 1) &&
          kindAt(x, y, z - 1);
        if (!kind || hidden) continue;
        const lat = Math.asin(y / Math.hypot(x, y, z)) / RAD;
        const lon = Math.atan2(x, z) / RAD;
        const color =
          kind === "core"
            ? OCEAN
            : Math.abs(lat) > 66
              ? ICE
              : isDry(lat, lon)
                ? SAND
                : GRASS[Math.floor(random() * GRASS.length)];
        cells.push({ x, y, z, color });
      }
  const earth = createBlocks(cells.length);
  const color = new THREE.Color();
  const units = cells.map((cell, i) => {
    earth.mesh.setColorAt(
      i,
      color.set(cell.color).multiplyScalar(0.88 + random() * 0.2)
    );
    return {
      ...cell,
      delay: ((cell.y + edge) / (2 * edge)) * 0.9 + random() * 0.4,
      phase: random() * 60,
    };
  });
  globe.add(earth.mesh);

  // One tower per country: a stack of small blocks pointing away from Earth.
  const spots = countries.slice(0, MAX_TOWERS).flatMap(({ code, count }) => {
    const at = locate(code);
    if (!at) return [];
    const up = new THREE.Vector3(
      Math.cos(at.lat) * Math.sin(at.lon),
      Math.sin(at.lat),
      Math.cos(at.lat) * Math.cos(at.lon)
    );
    return [{ up, lon: at.lon, height: 1 + Math.round(Math.log2(count + 1)) }];
  });
  const lights = spots.flatMap((spot, n) =>
    Array.from({ length: Math.min(6, spot.height) }, (_, level) => ({
      ...spot,
      n,
      level,
      turn: new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        spot.up
      ),
    }))
  );
  const towers = createBlocks(Math.max(1, lights.length));
  towers.mesh.count = lights.length;
  lights.forEach(({ n }, i) =>
    towers.mesh.setColorAt(i, color.set(TOWER[n % TOWER.length]))
  );
  globe.add(towers.mesh);

  const bit = createBit(random);
  const bitScale = (R * 0.62) / BIT_HEIGHT;
  bit.root.position.y = R + 1.2;
  object.add(bit.root);

  // The country with the most players turns past you first.
  const home = -(spots[0]?.lon ?? 1.4) - (reduced ? 0.2 : 0.75);
  let turned = -2.4;
  let boost = 0;
  let hopAt = -9;
  let clock = 0;
  onClick(() => {
    boost = 7;
    hopAt = clock;
  });

  /** Seconds until the last block, of Earth and of the towers, is in place. */
  const settledAt = Math.max(
    ...units.map((u) => u.delay + 0.7),
    ...lights.map((spot) => 1.7 + spot.n * 0.03 + spot.level * 0.09)
  );
  let settled = false;

  const matrix = new THREE.Matrix4();
  const still = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();

  return {
    object,
    haze: ["#0f4f8f", "#0c3f7a"],
    layout(area) {
      const scale = Math.min(
        area.width / (2 * R + 12),
        area.height / (2 * R + 11)
      );
      object.scale.setScalar(scale);
      object.position.set(area.x, FLOOR + scale * (R + 3.2), 0);
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      boost *= Math.exp(-1.1 * dt);
      const arrived = easeOut(clamp01(age / 2.6));
      if (!reduced && arrived === 1) turned += dt * 0.14;
      if (!reduced) turned += dt * boost;
      globe.rotation.y =
        home + turned + 2.4 * arrived + (reduced ? 0 : pointer.x * 0.5);

      units.forEach((u, i) => {
        const twinkle = Math.max(0, Math.sin(t * 0.7 + u.phase)) ** 30;
        earth.glow.setX(i, 0.1 + twinkle * 0.5);
        if (settled) return;
        const rise = easeOut(clamp01((age - u.delay) / 0.7));
        const far = 1 + (1 - rise) * 1.2;
        position.set(u.x * far, u.y * far, u.z * far);
        earth.mesh.setMatrixAt(
          i,
          matrix.compose(position, still, size.setScalar(0.96 * rise))
        );
      });
      earth.mesh.instanceMatrix.needsUpdate = !settled;
      earth.glow.needsUpdate = true;

      lights.forEach((spot, i) => {
        // A pulse runs up each tower.
        const pulse = Math.max(
          0,
          Math.sin(t * 2.2 - spot.level * 0.8 + spot.n)
        );
        towers.glow.setX(i, 0.55 + pulse * 0.6);
        if (settled) return;
        const grown = easeOut(
          clamp01((age - 1.3 - spot.n * 0.03 - spot.level * 0.09) / 0.4)
        );
        position.copy(spot.up).multiplyScalar(R + 1.7 + spot.level * 0.92);
        towers.mesh.setMatrixAt(
          i,
          matrix.compose(position, spot.turn, size.setScalar(0.86 * grown))
        );
      });
      towers.mesh.instanceMatrix.needsUpdate = !settled;
      settled = age > settledAt;
      towers.glow.needsUpdate = true;

      const landed = easeOut(clamp01((age - 1.5) / 0.6));
      const hop = Math.sin(clamp01((clock - hopAt) / 0.6) * Math.PI);
      const pace = t * 7;
      const stride = Math.sin(pace) * 0.6;
      bit.root.scale.setScalar(bitScale * Math.min(1, landed * 4));
      bit.root.position.y =
        R + 1.2 + (1 - landed) * 14 + hop * 3 + Math.abs(Math.cos(pace)) * 0.2;
      bit.root.rotation.y = -0.7 + pointer.x * 0.3;
      bit.legL.rotation.x = stride;
      bit.legR.rotation.x = -stride;
      bit.armL.rotation.set(-stride, 0, -0.1 - hop * 2.4);
      bit.armR.rotation.set(stride, 0, 0.1 + hop * 2.4);
      bit.head.rotation.set(-pointer.y * 0.2, 0.3 + pointer.x * 0.3, 0);
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
  };
};
