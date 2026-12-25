# Leaderboard caching

Building the leaderboard needs GitHub stats for every public player, so the result is cached in several layers. This page explains them, how changes reach the board, and the rebuild endpoints.

## Layers

| Layer                       | Where                                                | Notes                                                                                                 |
| --------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Next.js data cache          | `getCachedLeaderboard()` in `src/lib/leaderboard.ts` | `unstable_cache`, tag `leaderboard`, rebuilt every 3 hours (`CACHE_REFRESH_SECONDS`)                  |
| In-process memory           | `src/lib/leaderboard.ts`                             | Fallback when the data cache fails; per server instance                                               |
| Shared cache (memory/Redis) | `src/lib/metrics-cache.ts`                           | Boards under `leaderboard:v1:<period>`, kept up to 6 hours (`CACHE_STALE_SECONDS`); Redis is optional |
| Player stats                | `src/lib/leaderboard.ts`                             | Each player's GitHub stats are reused for about 6 hours; their last good stats are kept 14 days       |
| `leaderboard_cache` table   | Supabase (in the baseline schema)                    | Written by `POST /api/leaderboard/rebuild` only. The app does not read it back today                  |

Archived seasons use the previous UTC calendar month, from the first day through the last day inclusive. A delayed close rebuilds the same interval. The archive uses monthly scoring and separate build parts without publishing to the live cache or reusing rolling snapshots. Existing results are left intact.

There are three boards: `all`, `month` (rolling 30 days) and `week`. `GET /api/leaderboard` also caches language-filtered boards (`?lang=`) in the shared cache.

`GET /api/leaderboard` reports which layer answered in the `x-devtrack-leaderboard-cache` response header (`memory`, `stale`, `error-stale`). When Upstash Redis is configured, only one instance builds a given board at a time (a 5-minute lock); the others serve the stale copy, or return `503` with `Retry-After: 5` if there is none.

## How changes reach the board

When a player turns their public profile or the leaderboard on or off (Settings), deletes their account, or signs in for the first time, `clearLeaderboardCache()` drops every layer and expires the `leaderboard` tag with `revalidateTag("leaderboard", { expire: 0 })`. The next request rebuilds the board, so the change is visible straight away. Players' last good stats are kept, so the rebuild doesn't refetch everyone from GitHub.

Use `{ expire: 0 }` for this tag. An object without `expire` (or a profile like `"max"`) means stale-while-revalidate: the first visitor after the change would still see the old board. `test/leaderboard-tag-expiry.test.ts` guards this.

Ranks on README badges and share cards come from the daily snapshots written by `/api/cron/gamification`, so they can lag the live board by up to a day.

## Rebuild endpoints (optional)

Both endpoints rebuild all three boards and refresh the shared cache. Neither is called by the scheduled jobs in `.github/workflows/hourly-jobs.yml`; boards rebuild on demand every 3 hours.

`GET /api/leaderboard/refresh` uses the same `CRON_SECRET` as the other scheduled jobs:

```bash
curl "https://<your-site>/api/leaderboard/refresh" \
  -H "Authorization: Bearer $CRON_SECRET"
```

`POST /api/leaderboard/rebuild` also writes each board to the `leaderboard_cache` table:

1. Set `LEADERBOARD_REBUILD_TOKEN` (a long random secret). For the table write, also set the Supabase server variables (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
2. Call it with the token in a header (a query-string token is not accepted):

```bash
curl -X POST "https://<your-site>/api/leaderboard/rebuild" \
  -H "x-devtrack-rebuild-token: $LEADERBOARD_REBUILD_TOKEN"
```

A full rebuild makes GitHub requests for every player whose stats are older than about 6 hours. On Netlify a request that sends nothing for 30 seconds is dropped, so on a large install prefer letting boards rebuild on demand. `LEADERBOARD_USER_CONCURRENCY` (default 5, 1 to 100) limits concurrent GitHub fetches during a build.

## Verifying

- After a rebuild, the `leaderboard_cache` rows have a fresh `payload` and `generated_at`.
- Toggle the leaderboard setting on a test account and reload `/leaderboard` once: the change should show on that first load.
