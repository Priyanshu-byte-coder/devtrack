# Badge API: Rate Limits

This page covers rate limiting on the DevTrack badge endpoints: who is limited, which headers come back, and what happens when GitHub's own limits are hit. For embedding badges, see [BADGE_API.md](../BADGE_API.md).

---

## Table of Contents

1. [Overview](#overview)
2. [Rate Limit Policy](#rate-limit-policy)
3. [Endpoints](#endpoints)
4. [Rate Limit Headers](#rate-limit-headers)
5. [HTTP 429 Responses](#http-429-responses)
6. [GitHub API Rate Limits](#github-api-rate-limits)
7. [Caching Behaviour](#caching-behaviour)
8. [Best Practices](#best-practices)
9. [Troubleshooting](#troubleshooting)
10. [Environment Variables](#environment-variables)
11. [Implementation Reference](#implementation-reference)

---

## Overview

Badge endpoints are public: no authentication is needed to fetch a badge. Two kinds of limit apply:

| Layer                          | Enforced by                                              | Applies to                                          | Limit                              |
| ------------------------------ | -------------------------------------------------------- | --------------------------------------------------- | ---------------------------------- |
| **DevTrack badge rate limit**  | `checkBadgeRateLimit()` in `src/lib/badge-rate-limit.ts` | streak and commits badges                           | 20 requests / minute / IP, shared  |
| **DevTrack stored-data limit** | `checkBadgeRateLimit(ip, "stored")`                      | open-source badge, Hall of Fame card and share card | 120 requests / minute / IP, shared |
| **GitHub API rate limit**      | GitHub                                                   | streak and commits badges (they call GitHub)        | GitHub's search limits (see below) |

The rank badge has no per-IP limit. It reads leaderboard snapshots, not the GitHub API, and every README view arrives from the same few GitHub image-proxy addresses.

---

## Rate Limit Policy

- **Scope:** per client IP. The IP comes from `getClientIp()` in `src/lib/rate-limit.ts`, which only trusts the forwarding header of the proxy named in `TRUSTED_PROXY`.
- **Live limit:** 20 requests per minute, **shared** by `/api/badge/streak-shield` and `/api/badge/commits`, which call GitHub.
- **Stored-data limit:** 120 requests per minute, **shared** by `/api/badge/opensource`, `/api/badge/hall-of-fame` and `/api/badge/card/*`, which only read DevTrack's database. Its counter is separate from the live one, so one never uses up the other.
- **Window:** a sliding-window estimate over 60 seconds: the current minute's count plus a weighted share of the previous minute's.
- **Storage:** in memory, per server instance. Counters are not shared between instances and reset when an instance restarts.

At 20 requests per minute, one client cannot use up a deployment's GitHub search quota on its own.

---

## Endpoints

| Endpoint                         | Parameters                                          | DevTrack limit     | Calls GitHub |
| -------------------------------- | --------------------------------------------------- | ------------------ | ------------ |
| `/api/badge/streak-shield`       | `user` (required)                                   | 20/min/IP, shared  | Yes          |
| `/api/badge/commits`             | `user` (required)                                   | 20/min/IP, shared  | Yes          |
| `/api/badge/opensource`          | `user` (required)                                   | 120/min/IP, shared | No           |
| `/api/badge/hall-of-fame`        | `user` (required), `style`, `theme`                 | 120/min/IP, shared | No           |
| `/api/badge/card/<login>/<spec>` | in the path                                         | 120/min/IP, shared | No           |
| `/api/badge/rank`                | `user` (required), `board` (`all`, `month`, `week`) | None               | No           |

---

## Rate Limit Headers

Successful streak and commits badges include:

| Header                  | Description                                      |
| ----------------------- | ------------------------------------------------ |
| `X-RateLimit-Remaining` | Requests left in the current window              |
| `X-RateLimit-Reset`     | Unix time (seconds) when the current window ends |

Their `429` responses add `X-RateLimit-Limit: 20` and `Retry-After`. The open-source badge and Hall of Fame card send rate-limit headers only when limited. The share card, rank badge and error badges send none.

### Example: successful response headers

```http
HTTP/1.1 200 OK
Content-Type: image/svg+xml; charset=utf-8
Cache-Control: public, max-age=300, s-maxage=3600, stale-while-revalidate=86400
ETag: "..."
X-Content-Type-Options: nosniff
X-RateLimit-Remaining: 18
X-RateLimit-Reset: 1718800260
```

A request with a matching `If-None-Match` gets `304 Not Modified`.

---

## HTTP 429 Responses

Streak and commits badges, over the DevTrack limit:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 45
X-RateLimit-Limit: 20
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1718800260
```

Body: plain text, `Rate limit exceeded`.

Open-source badge and Hall of Fame card, over the DevTrack limit: **not** a `429`. They answer `200` with an image that says to try again, `Cache-Control: no-store` and `Retry-After`. GitHub's image proxy shows a broken icon for any other status, and `no-store` keeps the message from outliving the limit. The share card redirects (`307`, `no-store`) to a general DevTrack card instead.

Streak and commits badges, when GitHub rate limits DevTrack: `429` with a JSON body describing GitHub's limit and a `Retry-After` header (see below).

### How to handle 429 in code

```typescript
const res = await fetch("/api/badge/commits?user=octocat");

if (res.status === 429) {
  const retryAfter = Number(res.headers.get("Retry-After") ?? 60);
  console.warn(`Rate limited. Retry after ${retryAfter} seconds.`);
  await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
  // retry the request
}
```

---

## GitHub API Rate Limits

The streak and commits badges use GitHub's commit search API, authenticated with `GITHUB_TOKEN` when it is set. Search has its own limits, separate from the 5,000 requests per hour of the core REST API: 30 requests per minute with a token, 10 without one.

When GitHub reports a rate limit, the badge route returns a JSON `429` with a `Retry-After` header instead of an image (`githubRateLimitResponse()` in `src/lib/github-rate-limit.ts`). Other GitHub failures return the badge's error image with status `500`.

The streak badge shows a neutral "syncing" badge (cached 5 minutes) when GitHub's search times out partway, rather than a wrong number.

**Signs your deployment is hitting GitHub limits:**

- Badges failing to load in READMEs, or `429` responses with a JSON body
- Rate-limit errors for GitHub calls in the server logs
- High badge traffic without `GITHUB_TOKEN` set

---

## Caching Behaviour

Every badge sends a short `Cache-Control` and an `ETag`, because GitHub's image proxy would otherwise keep a README image for a long time.

| Endpoint                                        | `Cache-Control`                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| `/api/badge/commits`                            | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `/api/badge/streak-shield`                      | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `/api/badge/opensource`                         | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `/api/badge/rank`                               | `public, max-age=300, s-maxage=1800, stale-while-revalidate=86400` |
| Streak "syncing" badge                          | `public, max-age=300, s-maxage=300`                                |
| Error badges (status 500)                       | `public, max-age=60`                                               |
| "invalid user" (400) and "user not found" (404) | `no-store`                                                         |

`max-age` applies to browsers and GitHub's image proxy; `s-maxage` applies to shared caches such as a CDN.

### What this means

- A badge in a README does not hit the rate limit on every page view: GitHub's proxy caches the image.
- A new commit shows up on the badge within minutes to about an hour, depending on which cache answers.
- To give GitHub's image proxy a different image URL, append a throwaway query parameter such as `&v=2` after the existing `user` parameter (for example, `https://devtrack.live/api/badge/commits?user=octocat&v=2`). DevTrack may still serve cached statistics, so this does not guarantee a fresher count.
- In README Markdown, change only the image URL inside the first pair of parentheses; leave the outer profile link unchanged. Use `&`, not a second `?`, because the image URL already has a query string.

---

## Best Practices

### Embedding badges

```markdown
[![DevTrack Streak](https://devtrack.live/api/badge/streak-shield?user=YOUR_USERNAME)](https://devtrack.live/u/YOUR_USERNAME)
[![DevTrack Commits](https://devtrack.live/api/badge/commits?user=YOUR_USERNAME)](https://devtrack.live/u/YOUR_USERNAME)
```

### Avoid fetching badges in CI

Don't `curl` a badge on every CI run. Put the badge URL in your README and let GitHub's proxy cache it.

### Self-hosting

On your own DevTrack instance, set `GITHUB_TOKEN` so the streak and commits badges use GitHub's authenticated search limit:

```bash
GITHUB_TOKEN=ghp_your_token_here
```

Set `TRUSTED_PROXY` to match your host (`vercel`, `netlify`, `cloudflare` or `none`). With `none`, forwarding headers are ignored and every visitor shares the `unknown` bucket.

---

## Troubleshooting

| Symptom                                       | Likely cause                                               | Fix                                                                                |
| --------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Badge shows an error state                    | GitHub API call failed                                     | Check `GITHUB_TOKEN`; check GitHub status                                          |
| `429` with a JSON body                        | GitHub rate limited the deployment                         | Set `GITHUB_TOKEN`; wait for `Retry-After`                                         |
| `429` with plain text                         | More than 20 live badge requests/min from one IP           | Wait for `Retry-After` seconds                                                     |
| "Try again" open-source badge or Hall of Fame | More than 120 stored-data requests/min from one IP         | Wait for `Retry-After` seconds                                                     |
| Everyone gets `429` on a self-hosted instance | `TRUSTED_PROXY` unset, so all visitors share one IP bucket | Set `TRUSTED_PROXY` for your host                                                  |
| Badge not updating                            | A cache is still fresh                                     | Wait, or append `&v=2` to the image URL inside the Markdown (not the profile link) |
| "invalid user" badge (400)                    | Username failed validation                                 | Check the username (letters, digits and single hyphens)                            |
| "user not found" badge (404)                  | Not a DevTrack member (or open-source widget hidden)       | Sign in to DevTrack first                                                          |

---

## Environment Variables

| Variable        | Required    | Description                                                  |
| --------------- | ----------- | ------------------------------------------------------------ |
| `GITHUB_TOKEN`  | Recommended | Token for the streak and commits badges' GitHub search calls |
| `TRUSTED_PROXY` | Recommended | Which proxy's forwarding header to trust for the client IP   |

Set them in `.env.local` for local development.

---

## Implementation Reference

| File                                              | Purpose                                                          |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `src/lib/badge-rate-limit.ts`                     | `checkBadgeRateLimit()` and `getBadgeClientIp()`                 |
| `src/lib/rate-limit.ts`                           | `getClientIp()` and `TRUSTED_PROXY` handling                     |
| `src/lib/gamification/badge-response.ts`          | `svgBadgeResponse()`: SVG headers, `ETag` and `304` handling     |
| `src/lib/badge-validation.ts`                     | Username checks and the "invalid user" / "user not found" badges |
| `src/app/api/badge/commits/route.ts`              | Commits badge                                                    |
| `src/app/api/badge/streak-shield/route.ts`        | Streak badge                                                     |
| `src/app/api/badge/opensource/route.ts`           | Open-source badge                                                |
| `src/app/api/badge/rank/route.ts`                 | Rank badge (no per-IP limit; reads leaderboard snapshots)        |
| `src/app/api/badge/hall-of-fame/route.ts`         | Hall of Fame card                                                |
| `src/app/api/badge/card/[login]/[spec]/route.tsx` | Share card                                                       |
| `src/lib/gamification/pixel-badge.ts`             | The badge frame, and `messageBadge()` for every error badge      |

---

## Related Documentation

- [BADGE_API.md](../BADGE_API.md): user-facing badge documentation
- [docs/api.md](./api.md): general API documentation
- [docs/caching.md](./caching.md): caching across DevTrack
- [CONTRIBUTING.md](../CONTRIBUTING.md): contribution guide
