import { VARY_ON_QUERY } from "@/lib/cdn-vary";

/**
 * An old Year in Code image that drew whatever numbers its link carried.
 * Links already posted elsewhere now show the live Year in Code card.
 */
export function GET() {
  return new Response(null, {
    status: 308,
    headers: {
      Location: "/wrapped/opengraph-image",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      ...VARY_ON_QUERY,
    },
  });
}
