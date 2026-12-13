import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import {
  createMemoryFixedWindowRateLimiter,
  getClientIp,
} from "@/lib/rate-limit";

const handler = NextAuth(authOptions);

const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

const authPostLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  pruneIntervalMs: RATE_LIMIT_WINDOW_MS,
  maxEntries: 5_000,
});

type AuthRouteContext = {
  params: Promise<{ nextauth: string[] }>;
};

export async function GET(req: NextRequest, ctx: AuthRouteContext) {
  const params = await ctx.params;
  return handler(req, { params });
}

export async function POST(req: NextRequest, ctx: AuthRouteContext) {
  const params = await ctx.params;
  const action = params.nextauth?.[0];

  const shouldRateLimit = action === "signin" || action === "callback";

  if (shouldRateLimit) {
    const ip = getClientIp(req);

    if (
      ip !== "unknown" &&
      !authPostLimiter.check(`nextauth:${ip}`, RATE_LIMIT_MAX).allowed
    ) {
      return NextResponse.redirect(
        new URL("/auth/signin?error=RateLimitError", req.url),
        { status: 303 }
      );
    }
  }

  return handler(req, { params });
}
