# DevTrack Badge API

Live, animated pixel badges for your GitHub README. They are SVG images rendered from your current DevTrack data, so they update on their own.

<p>
  <img src="https://devtrack.live/api/badge/rank?user=priyanshu-byte-coder" alt="Example rank badge" height="72" />
  <img src="https://devtrack.live/api/badge/streak-shield?user=priyanshu-byte-coder" alt="Example streak badge" height="72" />
  <img src="https://devtrack.live/api/badge/commits?user=priyanshu-byte-coder" alt="Example commits badge" height="72" />
</p>

## Quick start

1. [Sign in to DevTrack](https://devtrack.live/auth/signin) with GitHub. New players start on the public leaderboard, which the rank badge needs.
2. Paste this into your profile README (the repository named after your username), replacing `YOUR_LOGIN`:

```md
[![DevTrack rank](https://devtrack.live/api/badge/rank?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
[![Coding streak](https://devtrack.live/api/badge/streak-shield?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
[![Commits this month](https://devtrack.live/api/badge/commits?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
```

3. Commit. Linking each badge to your profile lets visitors open your full player card.

A step-by-step version lives at [devtrack.live/guides/github-stats-readme](https://devtrack.live/guides/github-stats-readme).

## Endpoints

All endpoints are public `GET` requests that return `image/svg+xml` (a `429` can be JSON or plain text). Usernames are case-insensitive.

### Rank badge

`GET /api/badge/rank?user=<login>[&board=all|month|week]`

Your rank on the leaderboard, tier, score, level progress and movement since the last daily snapshot.

| Parameter | Required | Values                          | Default |
| --------- | -------- | ------------------------------- | ------- |
| `user`    | yes      | GitHub username                 |         |
| `board`   | no       | `all`, `month` (season), `week` | `all`   |

- Ranked players get the full badge. Players who aren't on the public leaderboard (or haven't been included in a snapshot yet) get an "unranked" badge.
- A missing or invalid `user` returns the unranked badge with status `400`.
- Reads cached leaderboard snapshots, never the GitHub API, so it has no per-IP rate limit (every README view arrives from GitHub's few image-proxy addresses).

Implementation: `src/app/api/badge/rank/route.ts`, rendered by `src/lib/gamification/rank-badge.ts`.

### Streak badge

`GET /api/badge/streak-shield?user=<login>`

Your current streak, your best streak and the last seven days as pixel blocks.

### Commits badge

`GET /api/badge/commits?user=<login>`

Commits so far this month, with a bar for how far through the month we are.

For both the streak and commits badges:

- The user must have a DevTrack account. Other usernames get a "user not found" badge (status `404`); invalid ones get an "invalid user" badge (status `400`).
- They call the GitHub API, so they are rate limited per IP (see below). If GitHub's own rate limit is hit, the response is a JSON `429` with `Retry-After` instead of an image.

Implementation: `src/app/api/badge/streak-shield/route.ts`, `src/app/api/badge/commits/route.ts`, rendered by `src/lib/gamification/stat-badge.ts` with the shared pixel primitives in `pixel-badge.ts`.

### Open-source badge

`GET /api/badge/opensource?user=<login>`

How many owners (organizations or users) have merged your PRs into their repositories with 1,000+ stars.

- Reads the `open_source_contributions` table filled by the daily `/api/cron/open-source` job, not the GitHub API.
- Non-members, and members who hid the open-source widget on their profile, get the "user not found" badge.
- Shares the per-IP limit for stored-data images with the Hall of Fame card (see below).

Implementation: `src/app/api/badge/opensource/route.ts`.

### Hall of Fame card

`GET /api/badge/hall-of-fame?user=<login>[&style=classic][&theme=<theme>]`

A full card: avatar, tier, six trophy tracks (commits, pull requests, code reviews, best streak, merged PRs into 1k+ star repos, best season rank) and the logos of the 1,000+ star projects you've contributed to. Tracks covered by a profile widget you hide (streak, contributions, open source) are left out.

| Parameter | Required | Values                                                                          | Default           |
| --------- | -------- | ------------------------------------------------------------------------------- | ----------------- |
| `user`    | yes      | GitHub username                                                                 |                   |
| `style`   | no       | `classic` for the plain card; anything else is the arcade trophy shelf          | arcade            |
| `theme`   | no       | arcade: `arcade`, `daylight`, `terminal`, `synthwave`; classic: `dark`, `light` | `arcade` / `dark` |

```md
[![DevTrack Hall of Fame](https://devtrack.live/api/badge/hall-of-fame?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
[![DevTrack Hall of Fame](https://devtrack.live/api/badge/hall-of-fame?user=YOUR_LOGIN&style=classic&theme=light)](https://devtrack.live/u/YOUR_LOGIN)
```

- Built only from stored DevTrack data, so it never calls the GitHub API; project logos come from the avatar CDN. The project list fills in as the daily `/api/cron/open-source` job reaches you, which can take a few days for a new player.
- Unknown and private profiles get a "No public DevTrack profile" card (status `404`); a missing or invalid `user` gets status `400`.
- Shares the per-IP limit for stored-data images with the open-source badge (see below).
- The arcade themes are its card colors: `arcade` is black, `daylight` white, `terminal` green and `synthwave` purple.

Implementation: `src/app/api/badge/hall-of-fame/route.ts`, rendered by `src/lib/gamification/hall-of-fame-card.ts` (arcade) and `hall-of-fame-classic.ts` (classic).

### Share card

`GET /api/badge/card/<login>/<size>-<scene>-<accent>-<stats>`

A PNG card you put together yourself on your own profile page (`/u/<you>#share`), which also gives you the finished address and README code.

| Part     | Values                                                                                                                       |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `login`  | GitHub username, in lower case                                                                                               |
| `size`   | `wide` (1200x630), `square` (1080x1080), `readme` (1200x400)                                                                 |
| `scene`  | `trophy`, `pyramid`, `rocket`, `arcade`                                                                                      |
| `accent` | `tier` (your tier's color), `cyan`, `green`, `orange`, `pink`                                                                |
| `stats`  | one to four of `score`, `streak`, `commits`, `prs`, `reviews`, `level`, `opensource`, `badges`, in this order, joined by `.` |

```md
[![My DevTrack card](https://devtrack.live/api/badge/card/your_login/readme-rocket-pink-score.streak.commits.prs)](https://devtrack.live/u/your_login)
```

- Every card has exactly one address. Any other spelling, an unknown or private profile, or going over the rate limit redirects (`307`) to a general DevTrack card.
- Stats you hide in your profile settings are left off, even when the address asks for them.
- `https://devtrack.live/u/<login>?card=<spec>` is your profile with that card as its link preview.
- Shares the per-IP limit for stored-data images (see below).

Implementation: `src/app/api/badge/card/[login]/[spec]/route.tsx`; addresses are read by `src/lib/gamification/card-spec.ts`.

## Caching

GitHub serves README images through its camo proxy and would otherwise keep them for a long time, so every badge sends an explicit, short `Cache-Control`, and the SVG ones an `ETag`:

| Badge        | Cache-Control                                                        |
| ------------ | -------------------------------------------------------------------- |
| Rank         | `public, max-age=300, s-maxage=1800, stale-while-revalidate=86400`   |
| Streak       | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400`   |
| Commits      | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400`   |
| Open source  | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400`   |
| Hall of Fame | `public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400` |
| Share card   | `public, max-age=300, s-maxage=86400, stale-while-revalidate=604800` |

Expect a change to show up within a few minutes on DevTrack, and a little longer inside a GitHub README. Error badges use shorter caches (`max-age=60`), and the "invalid user" and "user not found" badges are not cached (`no-store`), so a fixed problem clears quickly.

## Rate limits

The streak and commits badges call GitHub, so they share a limit of **20 requests per minute per IP**, then return `429`. The open-source badge, Hall of Fame card and share card are drawn from stored data and share their own limit of **120 requests per minute per IP**; over it the first two return an uncached "try again" image with status `200`, because GitHub's image proxy shows a broken icon for anything else, and the share card redirects to a general DevTrack card. The rank badge has no per-IP limit. Details, headers and environment variables: [docs/badge-rate-limits.md](./docs/badge-rate-limits.md).

## Self-hosting

Badges work on any DevTrack deployment: swap `https://devtrack.live` for your own domain. The streak and commits badges call GitHub with `GITHUB_TOKEN` when it is set; without it they use GitHub's much lower unauthenticated search limit. The rank badge needs the daily gamification job (`/api/cron/gamification`) to have written snapshots, and the open-source badge and Hall of Fame project logos need `/api/cron/open-source`.

## Support

- Bugs: [open an issue](https://github.com/Priyanshu-byte-coder/devtrack/issues/new/choose)
- Questions: [Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions)
