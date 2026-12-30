# Caching in DevTrack

DevTrack caches at several layers to save GitHub API quota, keep the dashboard fast and keep serverless CPU use low.

| Layer                       | Location                                           | Scope                              | Backend                             |
| --------------------------- | -------------------------------------------------- | ---------------------------------- | ----------------------------------- |
| GitHub response cache       | `src/lib/github-request.ts`                        | Per GitHub credential, per request | Memory + Upstash Redis (optional)   |
| Metrics cache               | `src/lib/metrics-cache.ts`                         | Per user, per endpoint             | Memory + Upstash Redis (optional)   |
| AI answer cache             | `src/lib/ai-cache.ts`                              | Per exact model request            | Metrics cache (Redis or memory)     |
| Leaderboard                 | `src/lib/leaderboard.ts`                           | Global boards                      | Next.js data cache, memory, Redis   |
| CDN copies of public pages  | `src/lib/public-page-cache.ts`, `/api/public-page` | Signed-out views of public pages   | Host CDN (Netlify or Vercel)        |
| API `Cache-Control` headers | Route handlers                                     | Per response                       | Browsers, GitHub's image proxy, CDN |

---

## GitHub response cache (`src/lib/github-request.ts`)

Every call to `api.github.com` goes through `githubRequest()`. It:

- caches `GET` responses and GraphQL queries (not mutations), keyed by a hash of the credential, method, URL, headers and body. Tokens never appear in cache keys.
- treats a cached response as fresh for 30 seconds (REST), 2 minutes (GraphQL) or 5 minutes (search). A caller can force revalidation with `cache: "no-cache"`; widgets that ask at the same moment then share one request for 15 seconds.
- keeps responses that have an `ETag` for 6 hours and revalidates them with `If-None-Match`, which costs no rate limit. Bodies over 256 KB are not stored.
- shares in-flight requests, limits concurrency per credential, and records rate-limit cooldowns (in Redis when configured) so other instances stop calling GitHub until the limit resets.

The underlying `fetch` uses `cache: "no-store"`, so Next.js never caches GitHub responses itself. Different users have different tokens, and Next.js fetch caching would not keep them apart.

---

## Metrics cache (`src/lib/metrics-cache.ts`)

The main cache for `/api/metrics/*` and several other routes.

### How it works

1. **In-process memory**: a `Map` that lives as long as the server instance. Capped at 500 entries; the least recently used entry is evicted first.
2. **Upstash Redis**: when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, reads and writes also go to Redis, so instances share entries. Without Redis the app works with memory only.

### The `withMetricsCache` pattern

```ts
import {
  withMetricsCache,
  metricsCacheKey,
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
} from "@/lib/metrics-cache";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const bypass = isMetricsCacheBypassed(req);

  const data = await withMetricsCache(
    {
      bypass,
      key: metricsCacheKey(userId, "streak"),
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    () => fetchStreakFromGitHub(session.accessToken)
  );

  return NextResponse.json(data);
}
```

On a hit, `withMetricsCache` returns the stored value without calling the loader. On a miss it calls the loader, stores the result and returns it. Concurrent calls with the same key share one load.

### Stale fallback

Routes can opt into a stale fallback on error:

```ts
withMetricsCache(
  {
    bypass,
    key,
    ttlSeconds,
    fallbackToStaleOnError: (err) => isGitHubRateLimitError(err),
  },
  loadFresh
);
```

A stale copy is stored next to the main entry with a TTL of `ttlSeconds + staleGraceSeconds` (default 24 hours). If the fresh load throws and `fallbackToStaleOnError` returns `true`, the stale value is returned instead of an error.

### Per-endpoint TTLs

```ts
export const METRICS_CACHE_TTL_SECONDS = {
  contributions: 5 * 60, //  5 minutes
  streak: 2 * 60, //  2 minutes
  streak_freeze: 2 * 60,
  activity: 10 * 60, // 10 minutes
  "productive-hours": 30 * 60, // 30 minutes
  discussions: 30 * 60,
  repos: 30 * 60,
  "pinned-repos": 60 * 60, //  1 hour
  "inactive-repos": 60 * 60,
  prs: 30 * 60,
  "pr-review-time": 30 * 60,
  insights: 30 * 60,
  issues: 30 * 60,
  languages: 21600, //  6 hours
  "coding-activity-insights": 30 * 60,
  compare: 30 * 60,
  "weekly-summary": 30 * 60,
  "commit-times": 30 * 60,
  "diff-trend": 30 * 60,
  "achievement-progress": 2 * 60 * 60, //  2 hours
  wrapped: 6 * 60 * 60, //  6 hours (longer for finished years)
};
```

Check `src/lib/metrics-cache.ts` for the current values.

### Cache key structure

```
metrics:{userId}:{endpoint}:{sorted-query-params}
```

Examples:

```
metrics:user_abc:streak:default
metrics:user_abc:contributions:days=30
metrics:user_abc:compare:target=octocat
```

### Cache bypass

A request skips the cache with:

- a query parameter: `?refresh=1`, `?bypassCache=1` or `?sync=1`
- the header `x-devtrack-cache-bypass: 1`

### Cache invalidation

When a GitHub `push` webhook arrives at `/api/webhooks/github`, the handler calls `invalidateUserMetricsCache()` for the pusher, which:

1. Removes the user's `metrics:{userId}:*` entries from the in-process map.
2. Deletes matching Redis keys with `SCAN` (so Redis is never blocked).

It then revalidates `/u/<login>` and `/dashboard`.

The leaderboard is cleared separately with `invalidateLeaderboardCache()`, which removes the cached boards (`leaderboard:v1:*`) and build locks but keeps each player's last good stats.

---

## AI answer cache (`src/lib/ai-cache.ts`)

AI output is cached by what was asked: the key is a hash of the exact model request (messages and parameters). The same input returns the stored answer without calling the provider; any change to the input is a new key, so nothing needs invalidating. Entries are kept for 7 days (`AI_CACHE_TTL_SECONDS`) in Redis when configured, otherwise in memory.

---

## Leaderboard

Building a board means GitHub data for every public player, so boards are cached in the Next.js data cache (tag `leaderboard`), in memory and in Redis. A board is rebuilt every 3 hours and a stale copy is kept for up to 6 hours. See [leaderboard-cache.md](./leaderboard-cache.md) for the layers, how changes reach the board, and the rebuild endpoints.

---

## CDN copies of public pages (`src/lib/public-page-cache.ts`)

Next.js marks rendered pages `private, no-store`, so the CDN would never keep them. For signed-out visitors on the default locale, `src/proxy.ts` rewrites requests for public pages (home, leaderboard, `/u/<user>`, `/compare`, `/top`, `/guides`, `/wrapped`, legal pages) to `/api/public-page/<key>`, where the key is the page path and query in base64url. The page must be in the path: Netlify builds its cache key from the path and ignores the query, so a `?src=` rewrite made every public page share one cache entry. That handler renders the page once without cookies and returns it with a cacheable header:

| Pages                                         | `Cache-Control`                                                      |
| --------------------------------------------- | -------------------------------------------------------------------- |
| Home, leaderboard, compare, wrapped           | `public, max-age=0, s-maxage=3600, stale-while-revalidate=86400`     |
| Profiles and `/top` boards                    | `public, max-age=0, s-maxage=21600, stale-while-revalidate=86400`    |
| Guest profiles (GitHub users not on DevTrack) | `public, max-age=0, s-maxage=604800, stale-while-revalidate=2592000` |
| Guides and legal pages                        | `public, max-age=0, s-maxage=86400, stale-while-revalidate=604800`   |
| "GitHub is busy" pages                        | `public, max-age=0, s-maxage=120`                                    |
| Errors (other than 404 and redirects)         | `no-store`                                                           |

The handler also sends the same value as `Netlify-CDN-Cache-Control`, with `durable` added for cacheable pages, so Netlify keeps one shared copy for every edge node instead of rendering once per node. Vercel ignores that header.

This layer is on when `VERCEL_ENV=production` or `PUBLIC_PAGE_CACHE=on` (set it on Netlify and other hosts).

Profile pages and share cards carry `Netlify-Cache-Tag` and `Vercel-Cache-Tag` headers (`public-profile:<login>`; members' share cards also `gamification`, which the nightly snapshot drops, so they show the new rank). When a user saves settings or deletes their account, `invalidatePublicProfile()` in `src/lib/public-profile-tags.ts` calls `revalidateTag(..., { expire: 0 })`, which drops the cached profile data and the CDN copies tagged with it.

---

## API `Cache-Control` headers

Most API routes return user-specific data and set no shared caching. Public routes set their own headers:

| Route                                               | `Cache-Control`                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| `/api/badge/rank`                                   | `public, max-age=300, s-maxage=1800, stale-while-revalidate=86400` |
| `/api/badge/commits`, `streak-shield`, `opensource` | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `/api/score-preview`                                | `public, max-age=300, s-maxage=1800, stale-while-revalidate=86400` |
| `/api/users/{login}/open-source`                    | `public, s-maxage=300, stale-while-revalidate=600`                 |
| `/api/og/user`, `/api/wrapped/og` (redirects)       | `public, max-age=3600, s-maxage=86400`                             |

Only `/api/public-page` sets `Netlify-CDN-Cache-Control` explicitly; these routes rely on `Cache-Control` alone. Netlify caches them from that header too: a badge request on devtrack.live comes back as a `Netlify Durable` hit (checked 2026-12-09).

All of these except `/api/users/{login}/open-source` draw their response from the query string (`?user=`, `?username=`), and Netlify's cache key ignores the query unless the response says otherwise. Each one sends `Netlify-Vary: query` (`VARY_ON_QUERY` in `src/lib/cdn-vary.ts`; `svgBadgeResponse` and `publicCacheHeaders` add it for you). Without it every badge, profile card and Year in Code card was the first user's copy for everyone (2026-12-13). `test/cdn-vary-guard.test.ts` fails when a route sets a shared `Cache-Control`, reads `searchParams` and doesn't vary on the query.

`src/lib/response-cache.ts` has `privateCacheHeaders()` and `publicCacheHeaders()` helpers; no route uses them today.

---

## Redis helper (`src/lib/redis-cache-helper.ts`)

A small wrapper for direct Redis reads and writes outside the metrics cache. `getCachedData()` and `setCachedData()` return `null` (rather than throwing) when Redis is not configured or fails. Today it caches the GitHub App installation token (`src/lib/github-app.ts`).

```ts
import { getCachedData, setCachedData } from "@/lib/redis-cache-helper";

const cached = await getCachedData<MyType>("my-key");
if (!cached) {
  const fresh = await computeExpensiveThing();
  await setCachedData("my-key", fresh, 300); // 5-minute TTL
}
```
