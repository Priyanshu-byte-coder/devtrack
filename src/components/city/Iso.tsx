import {
  box,
  GREENS,
  ORANGE,
  projector,
  windows,
  type Paint,
  type Point,
  type Project,
} from "./geometry";

const path = (shapes: Point[][]) =>
  shapes
    .map(
      (shape) =>
        `M${shape.map((p) => p.map((n) => +n.toFixed(1)).join(" ")).join("L")}Z`
    )
    .join("");

/** One box, with lit windows when it has floors. */
function Box({
  at,
  x,
  y,
  size,
  z = 0,
  height,
  paint,
  across = 0,
  step = 17,
  seed = 0,
}: {
  at: Project;
  x: number;
  y: number;
  size: number;
  z?: number;
  height: number;
  paint: Paint;
  /** Windows to a floor on each wall. */
  across?: number;
  step?: number;
  seed?: number;
}) {
  const [roof, right, left] = box(at, x, y, size, size, z, height);
  const lit = windows(at, x, y, size, z, z + height, across, step, seed);
  return (
    <>
      <path d={path([left])} fill={paint[2]} />
      <path d={path([right])} fill={paint[1]} />
      <path d={path([roof])} fill={paint[0]} />
      {across > 0 && (
        <>
          <path d={path(lit.left)} fill={paint[3]} />
          <path d={path(lit.right)} fill={paint[4]} />
        </>
      )}
    </>
  );
}

const PAVEMENT: Paint = ["#fff7d1", "#d8c98a", "#c2b172", "", ""];
const LAWN: Paint = ["#a6eca0", "#5bb865", "#46a052", "", ""];

/** One building on its own plot, `share` (0 to 1) of full height. */
export function House({
  share,
  seed,
  you = false,
}: {
  share: number;
  seed: number;
  you?: boolean;
}) {
  const height = 70 + 190 * share;
  const base = height + 48;
  const at = projector(90, base, 124);
  const paint = you ? ORANGE : GREENS[3];
  return (
    <svg aria-hidden="true" viewBox={`0 0 180 ${Math.ceil(base + 56)}`}>
      <Box
        at={at}
        x={-0.7}
        y={-0.7}
        size={1.4}
        z={-8}
        height={8}
        paint={PAVEMENT}
      />
      <Box
        at={at}
        x={-0.39}
        y={-0.39}
        size={0.78}
        height={height}
        paint={paint}
        across={5}
        seed={seed * 7}
      />
      {!you && (
        <Box
          at={at}
          x={-0.15}
          y={-0.15}
          size={0.3}
          z={height}
          height={12}
          paint={paint}
        />
      )}
    </svg>
  );
}

/** Four storeys, each as thick as its part of the score. */
export function ScoreTower({ parts }: { parts: number[] }) {
  const at = projector(190, 500, 170);
  return (
    <svg aria-hidden="true" viewBox="0 0 380 610">
      <Box
        at={at}
        x={-1.05}
        y={-1.05}
        size={2.1}
        z={-16}
        height={16}
        paint={LAWN}
      />
      {parts.map((part, i) => {
        const height = part * 355;
        const below = parts
          .slice(0, i)
          .reduce((sum, p) => sum + p * 355 + 13, 0);
        return (
          <Box
            key={i}
            at={at}
            x={-0.5}
            y={-0.5}
            size={1}
            z={below}
            height={height}
            paint={GREENS[[1, 2, 3, 5][i]]}
            across={6}
            seed={i * 20 + 3}
          />
        );
      })}
    </svg>
  );
}

const PLOTS = [
  [-0.88, -0.88, 0.62],
  [0.08, -0.88, 0.8],
  [-0.88, 0.08, 0.5],
  [0.08, 0.08, 1],
];

/** A tier's block of four buildings; `tier` counts from the lowest. */
export function TierBlock({ tier }: { tier: number }) {
  const tallest = [40, 62, 96, 142, 205, 285][tier];
  const base = tallest + 24;
  const at = projector(106, base, 92);
  return (
    <svg aria-hidden="true" viewBox={`0 0 212 ${base + 64}`}>
      <Box
        at={at}
        x={-1.1}
        y={-1.1}
        size={2.2}
        z={-10}
        height={10}
        paint={LAWN}
      />
      {PLOTS.map(([x, y, share], i) => (
        <Box
          key={i}
          at={at}
          x={x}
          y={y}
          size={0.8}
          height={tallest * share}
          paint={GREENS[tier]}
          across={4}
          step={13}
          seed={tier * 40 + i * 5}
        />
      ))}
    </svg>
  );
}
