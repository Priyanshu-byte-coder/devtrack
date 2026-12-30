/** How the pyramid's light passes are coloured and added up by the shader. */

/** The brightest light a pass can hold; as rendered. */
export const PEAK = 8;
/** And the brightest glow. Lower, to keep more steps in the dark. */
export const GLOW = 2;

export interface Light {
  name: string;
  /** Linear, not sRGB. */
  color: [number, number, number];
  power: number;
}

const linear = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as [
    number,
    number,
    number,
  ];

export const LIGHTS: Light[] = [
  { name: "bronze", color: linear("#ff8a4a"), power: 0.55 },
  { name: "silver", color: linear("#b9cdfa"), power: 0.4 },
  { name: "gold", color: linear("#ffb52e"), power: 0.55 },
  { name: "platinum", color: linear("#1fe0c4"), power: 0.6 },
  { name: "diamond", color: linear("#3f7bff"), power: 0.95 },
  { name: "legend", color: linear("#a549ff"), power: 1.15 },
  { name: "crown", color: linear("#fff1d6"), power: 1 },
  { name: "ambient", color: linear("#5d78d8"), power: 1 },
];

/** The night behind everything, linear. */
export const NIGHT = linear("#070b1f");
