import { FACE_GRID, INK, moodPath, type Mood } from "./film/faces";

/** One of the landing's pixel people, standing still. */
export default function PixelFace({
  color,
  mood = "open",
  className,
}: {
  color: string;
  mood?: Mood;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${FACE_GRID} ${FACE_GRID}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={`M0 0h${FACE_GRID}v${FACE_GRID}h-${FACE_GRID}z`} fill={color} />
      <path d={moodPath(mood)} fill={INK} />
    </svg>
  );
}
