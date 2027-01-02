import { NextRequest, NextResponse } from "next/server";
import { LINK_CODE, linkDestination, taggedUrl } from "@/lib/admin/links";
import {
  createMemoryFixedWindowRateLimiter,
  getClientIp,
} from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// A classroom can share one address. Over the limit still redirects, it just
// isn't counted.
const CLICKS_PER_MINUTE = 30;
const limiter = createMemoryFixedWindowRateLimiter({ windowMs: 60_000 });

// "Cubot" is a phone brand.
const ROBOT =
  /(?<!cu)bot\b|crawl|spider|preview|facebookexternalhit|facebookcatalog|meta-external|embedly|iframely|headless|lighthouse/i;

/** Chat apps fetch a link to draw its preview; only people count as clicks. */
function isPerson(req: NextRequest): boolean {
  if (req.method !== "GET") return false;
  const header = (name: string) => req.headers.get(name) ?? "";
  if (
    /prefetch|prerender|preview/i.test(
      `${header("sec-purpose")} ${header("purpose")} ${header("x-moz")}`
    )
  )
    return false;
  // Older in-app browsers don't send it.
  if (!["", "document"].includes(header("sec-fetch-dest"))) return false;
  const agent = header("user-agent");
  return /^(Mozilla|Opera)\//.test(agent) && !ROBOT.test(agent);
}

function withinLimit(req: NextRequest): boolean {
  const ip = getClientIp(req);
  return ip === "unknown" || limiter.check(ip, CLICKS_PER_MINUTE).allowed;
}

/** Then the home page: whoever tapped the link is waiting. */
const DATABASE_WAIT_MS = 3000;

async function openLink(code: string, count: boolean) {
  try {
    const { data, error } = await supabaseAdmin
      .rpc("open_campaign_link", { p_code: code, p_count: count })
      .abortSignal(AbortSignal.timeout(DATABASE_WAIT_MS));
    if (error)
      console.error("[go] Could not open link:", error.code || error.message);
    return error ? null : data;
  } catch (error) {
    console.error("[go] Could not open link:", error);
    return null;
  }
}

/**
 * GET /go/<code>: a short link to a page on this site. The page gets the
 * link's UTM tags, which name this exact link. An unknown code, or a database
 * that doesn't answer, leads to the home page.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const code = (await params).code.toLowerCase();
  const origin = new URL(process.env.NEXTAUTH_URL || req.url).origin;
  const link = LINK_CODE.test(code)
    ? await openLink(code, isPerson(req) && withinLimit(req))
    : null;
  // Checked when the link was made, and again in case the rules changed.
  const destination = link && linkDestination(link.destination, origin);
  const to =
    link && destination
      ? taggedUrl(origin, { ...link, destination, code })
      : new URL("/", origin);

  // Not permanent: browsers remember those, so later clicks wouldn't count.
  return NextResponse.redirect(to, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
