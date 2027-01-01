import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";
import { signInHref } from "@/lib/sign-in-href";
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

/**
 * Back to the sign-in page, which explains the limit and keeps the way back.
 * NextAuth's signIn() posts `json=true` and goes to the `url` it gets; a
 * redirect would hand it a page it can't read.
 */
async function rateLimited(req: NextRequest) {
  const body = new URLSearchParams(await req.text().catch(() => ""));
  const url = new URL(
    signInHref(body.get("callbackUrl"), {
      error: "RateLimitError",
      origin: process.env.NEXTAUTH_URL ?? req.url,
    }),
    req.url
  );
  return body.get("json") === "true"
    ? NextResponse.json({ url: url.href }, { status: 429 })
    : NextResponse.redirect(url, { status: 303 });
}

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
      return rateLimited(req);
    }
  }

  return handler(req, { params });
}
