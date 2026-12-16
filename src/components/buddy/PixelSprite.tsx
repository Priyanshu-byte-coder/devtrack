import {
  FRAMES,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  frameToPaths,
  type FrameName,
} from "./sprites";

const PATHS = Object.fromEntries(
  Object.entries(FRAMES).map(([name, rows]) => [name, frameToPaths(rows)])
) as Record<FrameName, ReturnType<typeof frameToPaths>>;

interface PixelSpriteProps {
  frame?: FrameName;
  /** Screen pixels per sprite pixel. */
  scale?: number;
  /** Face left instead of right. */
  flip?: boolean;
  className?: string;
}

/** Bit, one frame. No hooks, so loading screens can render it on the server. */
export default function PixelSprite({
  frame = "idle",
  scale = 3,
  flip = false,
  className,
}: PixelSpriteProps) {
  return (
    <svg
      width={SPRITE_WIDTH * scale}
      height={SPRITE_HEIGHT * scale}
      viewBox={`0 0 ${SPRITE_WIDTH} ${SPRITE_HEIGHT}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      {PATHS[frame].map((path) => (
        <path key={path.color} d={path.d} fill={path.color} />
      ))}
    </svg>
  );
}
