import { getClientIp as getIp } from "@/lib/rate-limit";
import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import {
  checkAuthRateLimit,
  isAuthSensitivePath,
  AUTH_LIMIT,
} from "@/lib/auth-rate-limit";
import { isStateChangingMethod, isCsrfExempt, validateCsrf } from "@/lib/csrf";
import {
  canonicalRedirectUrl,
  lowercaseProfilePath,
} from "@/lib/canonical-host";
import { signInHref } from "@/lib/sign-in-href";
import { isAdminId, isFreshAdmin } from "@/lib/admin/access";
import { isProbePath } from "@/lib/probe-paths";
import { localeCookieName } from "@/i18n/config";
import {
  PUBLIC_CACHE_PARAM,
  isPublicCacheable,
  publicPageCacheEnabled,
  publicPageRewritePath,
  publicPageSource,
} from "@/lib/public-page-cache";
import {
  internalRenderToken,
  isInternalRender,
} from "@/lib/public-page-render-auth";

const isDev = process.env.NODE_ENV === "development";
const memoryBuckets = new Map<string, number[]>();

// Development and tests allow more requests during rapid dashboard refreshes.
const useRelaxedLimits = isDev || process.env.NODE_ENV === "test";
const RATE_LIMIT_CONFIG = {
  // Metrics and contact share a 60-second sliding window.
  WINDOW_SECONDS: 60,
  AUTHENTICATED_LIMIT: useRelaxedLimits ? 5000 : 60,
  ANONYMOUS_LIMIT: useRelaxedLimits ? 1000 : 10,
  // State-changing API requests have their own bucket in the same window.
  WRITE_AUTHENTICATED_LIMIT: useRelaxedLimits ? 5000 : 60,
  WRITE_ANONYMOUS_LIMIT: useRelaxedLimits ? 1000 : 10,

  // OAuth callbacks use the separate 15-minute window in auth-rate-limit.ts.
  AUTH_LIMIT: useRelaxedLimits ? 1000 : AUTH_LIMIT,
} as const;

// Warn in production if Upstash Redis is not configured (rates reset on cold starts)
if (
  process.env.NODE_ENV === "production" &&
  !process.env.UPSTASH_REDIS_REST_URL
) {
  console.warn(
    "UPSTASH_REDIS_REST_URL is not set – rate limits will use in-memory storage and reset on cold starts."
  );
}

type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
};

function buildHeaders(result: RateLimitResult) {
  const headers = new Headers();
  headers.set("X-RateLimit-Limit", String(result.limit));
  headers.set("X-RateLimit-Remaining", String(result.remaining));
  headers.set("X-RateLimit-Reset", String(result.reset));

  if (!result.allowed) {
    headers.set(
      "Retry-After",
      String(Math.max(result.reset - Math.floor(Date.now() / 1000), 1))
    );
  }

  return headers;
}

/**
 * In-memory sliding-window rate-limit store.
 * Each key maps to an array of request timestamps (milliseconds).
 * Entries are pruned once the map exceeds 500 keys.
 */

function pruneMemoryBuckets(now: number) {
  if (memoryBuckets.size < 500) {
    return;
  }

  const cutoff = now - RATE_LIMIT_CONFIG.WINDOW_SECONDS * 1000;
  for (const [key, values] of Array.from(memoryBuckets.entries())) {
    const active = values.filter((timestamp: number) => timestamp > cutoff);
    if (active.length === 0) {
      memoryBuckets.delete(key);
    } else {
      memoryBuckets.set(key, active);
    }
  }
}

function checkMemoryLimit(
  key: string,
  limit: number,
  now: number
): RateLimitResult {
  pruneMemoryBuckets(now);

  const cutoff = now - RATE_LIMIT_CONFIG.WINDOW_SECONDS * 1000;
  const active = (memoryBuckets.get(key) ?? []).filter(
    (timestamp) => timestamp > cutoff
  );
  const reset = Math.ceil(
    ((active[0] ?? now) + RATE_LIMIT_CONFIG.WINDOW_SECONDS * 1000) / 1000
  );

  if (active.length >= limit) {
    memoryBuckets.set(key, active);
    return { allowed: false, limit, remaining: 0, reset };
  }

  active.push(now);
  memoryBuckets.set(key, active);

  return {
    allowed: true,
    limit,
    remaining: Math.max(limit - active.length, 0),
    reset,
  };
}

/**
 * ATOMIC LUA EVALUATION IN UPSTASH REDIS
 */
async function checkUpstashLimit(
  key: string,
  limit: number,
  now: number
): Promise<RateLimitResult | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  const cutoff = now - RATE_LIMIT_CONFIG.WINDOW_SECONDS * 1000;
  const reset = Math.ceil(
    (now + RATE_LIMIT_CONFIG.WINDOW_SECONDS * 1000) / 1000
  );
  const memberToken = `${now}:${Math.random().toString(36).slice(2)}`;

  const luaScript = `
    local key = KEYS[1]
    local cutoff = tonumber(ARGV[1])
    local now = tonumber(ARGV[2])
    local limit = tonumber(ARGV[3])
    local windowSeconds = tonumber(ARGV[4])
    local member = ARGV[5]
    redis.call('ZREMRANGEBYSCORE', key, 0, cutoff)
    local currentCount = redis.call('ZCARD', key)
    if currentCount >= limit then
      return {0, currentCount}
    else
      redis.call('ZADD', key, now, member)
      redis.call('EXPIRE', key, windowSeconds)
      return {1, currentCount + 1}
    end
  `;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        luaScript,
        1,
        key,
        String(cutoff),
        String(now),
        String(limit),
        String(RATE_LIMIT_CONFIG.WINDOW_SECONDS),
        memberToken,
      ]),
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (
      !Array.isArray(data.result) ||
      data.result.length !== 2 ||
      !data.result.every(
        (value: unknown) => typeof value === "number" && Number.isFinite(value)
      )
    )
      return null;
    const [allowedFlag, currentCount] = data.result as [number, number];
    return {
      allowed: allowedFlag === 1,
      limit,
      remaining: Math.max(limit - currentCount, 0),
      reset,
    };
  } catch (error) {
    console.error(
      "Rate-limiter cloud pipeline failure, falling back to local memory storage:",
      error
    );
    return null;
  }
}

/**
 * Writes that skip the write limit. Webhook senders and mail providers'
 * one-click unsubscribe share a few IPs and prove themselves with a signature
 * or secret; /api/auth has its own limiter.
 */
const WRITE_LIMIT_EXEMPT_PREFIXES = [
  "/api/webhooks/github",
  "/api/webhooks/dispatch",
  "/api/unsubscribe",
  "/api/auth/",
];

function isLimitedWrite(method: string, pathname: string): boolean {
  return (
    pathname.startsWith("/api/") &&
    isStateChangingMethod(method) &&
    !WRITE_LIMIT_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

async function checkRateLimit(
  bucket: "metrics" | "write",
  identifier: string,
  limit: number
) {
  const now = Date.now();
  const key = `${bucket}-rate-limit:${identifier}`;
  return (
    (await checkUpstashLimit(key, limit, now)) ??
    checkMemoryLimit(key, limit, now)
  );
}

export async function proxy(req: NextRequest) {
  // Scanner probes get a bare 404 here instead of a rendered not-found page.
  if (isProbePath(req.nextUrl.pathname)) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "public, max-age=86400" },
    });
  }

  const canonical = canonicalRedirectUrl(
    req.headers.get("host") ?? "",
    req.nextUrl.pathname + req.nextUrl.search
  );
  if (canonical) return NextResponse.redirect(canonical, 308);

  const profilePath =
    req.method === "GET" || req.method === "HEAD"
      ? lowercaseProfilePath(req.nextUrl.pathname)
      : null;
  if (profilePath) {
    const url = req.nextUrl.clone();
    url.pathname = profilePath;
    return NextResponse.redirect(url, 308);
  }

  const pathname = req.nextUrl.pathname;
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://avatars.githubusercontent.com https://github.com https://github.githubassets.com https://*.clarity.ms https://c.bing.com",
    "connect-src 'self' https://api.github.com https://vitals.vercel-insights.com https://*.clarity.ms https://c.bing.com https://*.ingest.sentry.io https://*.ingest.de.sentry.io",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    // Browsers also apply this to the redirect after a sign-in form post.
    "form-action 'self' https://github.com",
    "object-src 'none'",
    ...(!isDev &&
    new URL(process.env.NEXTAUTH_URL ?? req.url).protocol === "https:"
      ? ["upgrade-insecure-requests"]
      : []),
  ].join("; ");
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const next = () => {
    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    response.headers.set("Content-Security-Policy", csp);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };

  // Signed-out, default-locale views of public pages share one cached copy
  // on Vercel's CDN, under their own key (see lib/public-page-cache.ts).
  // Without a secret the handler can't mark its own render request, and
  // rewriting that request would send it round in a loop.
  if (
    publicPageCacheEnabled() &&
    internalRenderToken() !== null &&
    isPublicCacheable({
      method: req.method,
      pathname,
      internalRender:
        req.nextUrl.searchParams.has(PUBLIC_CACHE_PARAM) &&
        isInternalRender(req.headers),
      cookieNames: req.cookies.getAll().map((cookie) => cookie.name),
      localeCookie: req.cookies.get(localeCookieName)?.value,
      headers: req.headers,
    })
  ) {
    const url = req.nextUrl.clone();
    // The page goes in the path: Netlify's cache key ignores this query.
    url.pathname = publicPageRewritePath(
      publicPageSource(pathname, req.nextUrl.searchParams)
    );
    url.search = "";
    // The handler returns the page's own CSP, matching its nonce.
    return NextResponse.rewrite(url);
  }

  // In production (HTTPS), NextAuth.js writes the session to the
  // __Secure-next-auth.session-token cookie (Secure flag set).
  // We must try the secure cookie first; the plain cookie is only
  // present in local development (HTTP, no Secure flag).
  const isProduction =
    new URL(process.env.NEXTAUTH_URL ?? req.url).protocol === "https:";

  const readToken = async () => {
    let token = await getToken({
      req,
      secret: process.env.NEXTAUTH_SECRET,
      secureCookie: isProduction,
      cookieName: isProduction
        ? "__Secure-next-auth.session-token"
        : "next-auth.session-token",
    });

    if (!token && (!isProduction || process.env.CI === "true")) {
      // Fallback: try the opposite cookie name to handle edge cases such as
      // a dev build or CI environment that somehow received a Secure cookie.
      token = await getToken({
        req,
        secret: process.env.NEXTAUTH_SECRET,
        secureCookie: !isProduction,
        cookieName: !isProduction
          ? "__Secure-next-auth.session-token"
          : "next-auth.session-token",
      });
    }

    return token?.error === "TokenRevoked" ? null : token;
  };

  const isApiStateChange =
    pathname.startsWith("/api/") &&
    isStateChangingMethod(req.method) &&
    !isCsrfExempt(pathname);

  if (isApiStateChange) {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json({ error: csrf.reason }, { status: 403 });
    }
  }

  const protectedRoutes = ["/dashboard"];
  const isProtectedRoute = protectedRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  const adminRoutes = ["/admin"];
  const isAdminRoute = adminRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  // Only these branches read the session; decrypting it for every public
  // page and API call was CPU spent on every request.
  const token = isProtectedRoute || isAdminRoute ? await readToken() : null;

  // Sign in, then on to the page they asked for.
  const toSignIn = () =>
    NextResponse.redirect(
      new URL(signInHref(pathname + req.nextUrl.search), req.url)
    );

  if ((isProtectedRoute || isAdminRoute) && !token) return toSignIn();

  if (isProtectedRoute) {
    return next();
  }

  if (isAdminRoute) {
    // Like any address that doesn't exist. Pages check again themselves.
    if (!isAdminId(token?.githubId)) {
      return new NextResponse("Not found", {
        status: 404,
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    if (!isFreshAdmin(token)) return toSignIn();
    return next();
  }

  if (isAuthSensitivePath(pathname)) {
    const ip = getIp(req);
    const authLimit = RATE_LIMIT_CONFIG.AUTH_LIMIT;
    const authResult = checkAuthRateLimit(ip, authLimit);

    if (!authResult.allowed) {
      console.warn("auth_rate_limit_hit", { ip, path: pathname });
      const headers = buildHeaders({ ...authResult, limit: authLimit });

      const acceptHeader = req.headers.get("accept") ?? "";
      if (acceptHeader.includes("text/html")) {
        // On the way back from GitHub, only NextAuth's cookie still knows
        // where the visitor was going.
        const returnTo = req.cookies.get(
          `${isProduction ? "__Secure-" : ""}next-auth.callback-url`
        )?.value;
        const href = signInHref(returnTo, {
          error: "RateLimit",
          origin: process.env.NEXTAUTH_URL ?? req.url,
        });
        return NextResponse.redirect(new URL(href, req.url), {
          status: 307,
          headers,
        });
      }

      return NextResponse.json(
        { error: "Too many authentication attempts. Please try again later." },
        { status: 429, headers }
      );
    }

    return next();
  }

  const isWrite = isLimitedWrite(req.method, pathname);
  const isRateLimitedPath =
    pathname.startsWith("/api/metrics/") || pathname === "/api/contact";

  if (!isWrite && !isRateLimitedPath) {
    return next();
  }

  const rateToken = await readToken();
  const githubId =
    typeof rateToken?.githubId === "string" ? rateToken.githubId : null;
  const ip = githubId ? null : getIp(req);
  if (!githubId && ip === "unknown") {
    return next();
  }
  const identifier = githubId ? `user:${githubId}` : `ip:${ip}`;
  const limit = githubId
    ? RATE_LIMIT_CONFIG[
        isWrite ? "WRITE_AUTHENTICATED_LIMIT" : "AUTHENTICATED_LIMIT"
      ]
    : RATE_LIMIT_CONFIG[isWrite ? "WRITE_ANONYMOUS_LIMIT" : "ANONYMOUS_LIMIT"];

  const result = await checkRateLimit(
    isWrite ? "write" : "metrics",
    identifier,
    limit
  );
  const headers = buildHeaders(result);

  if (!result.allowed) {
    const isContact = req.nextUrl.pathname.startsWith("/api/contact");
    console.warn(
      isContact
        ? "contact_rate_limit_hit"
        : isWrite
          ? "write_rate_limit_hit"
          : "metrics_rate_limit_hit",
      {
        identifier,
        path: req.nextUrl.pathname,
        limit,
      }
    );
    return NextResponse.json(
      {
        error: isContact
          ? "Too many submissions. Please retry shortly."
          : isWrite
            ? "Too many requests. Please retry shortly."
            : "Too many metrics requests. Please retry shortly.",
      },
      { status: 429, headers }
    );
  }

  const response = next();
  headers.forEach((value, key) => response.headers.set(key, value));

  if (req.method === "GET") {
    response.headers.set("Cache-Control", "private, no-store");
  }

  return response;
}

export const config = {
  matcher: [
    // api/public/ (the documented public profile JSON, not api/public-page) is
    // excluded for the same reason: it sets its own CDN cache header, which
    // the "private, no-store" stamp below would override.
    // api/badge/ is excluded: badges are public, cookie-free images embedded in
    // READMEs and fetched through GitHub's image proxy. This proxy stamps
    // "private, no-store" and the page CSP on everything it touches, which
    // stopped every badge from being cached anywhere; the badge routes set
    // their own cache headers and a sandboxing CSP. Profile share cards
    // (u/<login>/opengraph-image), duel cards (compare/<a>-vs-<b>/
    // opengraph-image), guide cards (guides/<slug>/opengraph-image) and the
    // Year in Code card (wrapped/opengraph-image) are public images too,
    // fetched by link
    // preview crawlers, so they're excluded for the same reason, as is the
    // public, cookie-free api/score-preview lookup. Files with a static
    // extension (icons, cursors, robots.txt, sitemap.xml, scripts) skip it
    // too: they need no CSP or session, and each pass was a billed
    // invocation that also marked them "no-store" so the CDN never kept them.
    "/((?!_next/static|_next/image|favicon.ico|favicon.svg|sw.js|workbox-|manifest.json|offline.html|api/badge/|api/public/|api/score-preview|api/users/[^/]+/open-source|u/[^/]+/opengraph-image|compare/[^/]+/opengraph-image|guides/[^/]+/opengraph-image|wrapped/opengraph-image|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|txt|xml|webmanifest|woff2?|ttf|css|js|map)$).*)",
  ],
};
