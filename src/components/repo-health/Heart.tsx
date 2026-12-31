/** Two pixel hearts: a big one to fill up, and a small one for rows. */
const BIG = [
  "..XXX.....XXX..",
  ".XXXXX...XXXXX.",
  "XXXXXXX.XXXXXXX",
  "XXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXX",
  ".XXXXXXXXXXXXX.",
  "..XXXXXXXXXXX..",
  "...XXXXXXXXX...",
  "....XXXXXXX....",
  ".....XXXXX.....",
  "......XXX......",
  ".......X.......",
];
const SMALL = [
  ".XX.XX.",
  "XXXXXXX",
  "XXXXXXX",
  ".XXXXX.",
  "..XXX..",
  "...X...",
];

const cells = (shape: string[]) =>
  shape.flatMap((row, y) =>
    [...row].flatMap((cell, x) => (cell === "X" ? [{ x, y }] : []))
  );
// From the bottom row up, so filling it looks like pouring.
const BIG_CELLS = cells(BIG).sort((a, b) => b.y - a.y || a.x - b.x);
const SMALL_CELLS = cells(SMALL);

/** The score as a heart that is filled up to it. */
export function BigHeart({ score }: { score: number }) {
  const full = Math.round((Math.min(100, score) / 100) * BIG_CELLS.length);
  return (
    <svg viewBox="0 0 15 13" className="health-heart" aria-hidden="true">
      {BIG_CELLS.map(({ x, y }, i) => (
        <rect
          key={`${x}-${y}`}
          x={x + 0.04}
          y={y + 0.04}
          width={0.92}
          height={0.92}
          data-on={i < full || undefined}
          data-shine={
            (i < full && x < 4 && x > 1 && y < 3 && y > 0) || undefined
          }
          style={{ animationDelay: `${(12 - y) * 45}ms` }}
        />
      ))}
    </svg>
  );
}

/** The score as five hearts, the last one partly filled. */
export function Hearts({ score }: { score: number }) {
  return (
    <span className="health-hearts" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((n) => {
        const share = Math.min(1, Math.max(0, score / 20 - n));
        return (
          <svg key={n} viewBox="0 0 7 6">
            {SMALL_CELLS.map(({ x, y }) => (
              <rect
                key={`${x}-${y}`}
                x={x}
                y={y}
                width={1.02}
                height={1.02}
                data-on={x < Math.round(share * 7) || undefined}
              />
            ))}
          </svg>
        );
      })}
    </span>
  );
}
