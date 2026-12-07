import { NextRequest, NextResponse } from "next/server";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import {
  isValidGitHubUsername,
  invalidUsernameBadgeResponse,
  userNotFoundBadgeResponse,
} from "@/lib/badge-validation";
import { getOpenSourceContributionsForUser } from "@/lib/open-source-contributions";

export const dynamic = "force-dynamic";

const CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

function renderOpenSourceBadgeSvg(orgCount: number): string {
  const label = "DevTrack";
  const value = `merged into ${orgCount} ${orgCount === 1 ? "org" : "orgs"} · 1k★+`;
  const labelWidth = 72;
  const valueWidth = Math.max(150, value.length * 7 + 20);
  const totalWidth = labelWidth + valueWidth;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="28" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <rect width="${labelWidth}" height="28" fill="#18181b"/>
  <rect x="${labelWidth}" width="${valueWidth}" height="28" fill="#0f766e"/>
  <text x="${labelWidth / 2}" y="18" fill="#f4f4f5" font-family="monospace" font-size="11" font-weight="700" text-anchor="middle">${label}</text>
  <text x="${labelWidth + valueWidth / 2}" y="18" fill="#ffffff" font-family="monospace" font-size="11" font-weight="700" text-anchor="middle">${value}</text>
</svg>`;
}

export async function GET(req: NextRequest) {
  const ip = getBadgeClientIp(req);
  const rl = await checkBadgeRateLimit(ip);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many badge requests. Please try again later." },
      { status: 429 }
    );
  }

  const rawUser = req.nextUrl.searchParams.get("user") ?? "";
  const username = normalizeGitHubUsername(rawUser);
  if (!username || !isValidGitHubUsername(username)) {
    return invalidUsernameBadgeResponse();
  }

  const { isMember, hidden, owners } =
    await getOpenSourceContributionsForUser(username);
  if (!isMember || hidden) {
    return userNotFoundBadgeResponse();
  }

  const svg = renderOpenSourceBadgeSvg(owners.length);
  return svgBadgeResponse(svg, req, { cacheControl: CACHE_CONTROL });
}
