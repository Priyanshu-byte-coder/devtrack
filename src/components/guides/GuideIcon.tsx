import { frameToPaths } from "@/components/buddy/sprites";
import { guideLook } from "@/components/guides/looks";

/** A guide's pixel picture on a black tile. Decorative. */
export default function GuideIcon({ slug }: { slug: string }) {
  const { px, pal } = guideLook(slug).icon;
  return (
    <span className="gd-icon" aria-hidden="true">
      <svg
        viewBox={`0 0 ${px[0].length} ${px.length}`}
        shapeRendering="crispEdges"
      >
        {frameToPaths(px, pal).map((path) => (
          <path key={path.color} d={path.d} fill={path.color} />
        ))}
      </svg>
    </span>
  );
}
