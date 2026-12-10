/**
 * The proxy's rewrite target for signed-out public pages. The page is named
 * by the path segment (see publicPageKey in lib/public-page-cache.ts), so each
 * page gets its own CDN cache entry on Netlify, whose cache key ignores the
 * `src` query the parent route reads. Only the key decides what is rendered:
 * any query on this URL is ignored, so a request can't store one page under
 * another page's key.
 */

import { NextRequest } from "next/server";
import { GET as renderPublicPage } from "../route";
import {
  PUBLIC_PAGE_ROUTE,
  PUBLIC_PAGE_SOURCE_PARAM,
  publicPageSourceFromKey,
} from "@/lib/public-page-cache";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> }
) {
  const source = publicPageSourceFromKey((await params).key);
  if (!source) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const url = new URL(PUBLIC_PAGE_ROUTE, req.nextUrl.origin);
  url.searchParams.set(PUBLIC_PAGE_SOURCE_PARAM, source);
  return renderPublicPage(new NextRequest(url, { method: req.method }));
}

export { GET as HEAD };
