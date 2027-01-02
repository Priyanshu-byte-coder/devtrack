# DevTrack API Documentation

## Overview

DevTrack has about 100 route handlers under `src/app/api/`: user settings, goals, metrics, notifications, public profiles, the leaderboard, README badges, integrations, AI features, webhooks and scheduled jobs.

This page is a human-readable guide. The machine-readable specification is the OpenAPI document in the repository.

---

## Interactive Documentation

DevTrack includes Swagger UI for exploring the API. After starting the development server, open:

`http://localhost:3000/api-docs`

The OpenAPI 3.1 specification is at `public/openapi.yaml`.

---

## Authentication

Most user-specific endpoints need a NextAuth session cookie (sign in with GitHub first). Unauthenticated requests usually return HTTP `401`:

```json
{
  "error": "Unauthorized"
}
```

The **Auth** column in the tables below uses these values:

| Value    | Meaning                                                                          |
| -------- | -------------------------------------------------------------------------------- |
| Session  | Signed-in NextAuth session cookie                                                |
| Public   | No authentication                                                                |
| Cron     | `Authorization: Bearer <CRON_SECRET>` (fails closed when `CRON_SECRET` is unset) |
| Dispatch | `Authorization: Bearer <WEBHOOK_DISPATCH_SECRET>`                                |

State-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) are checked for CSRF in `src/proxy.ts`: when a request carries an `Origin` or `Referer` header, it must match the site. Webhook and rate-limit routes are exempt.

---

## API Route Reference

### Authentication and linked accounts

| Method   | Route                                  | Auth    | Description                                                          |
| -------- | -------------------------------------- | ------- | -------------------------------------------------------------------- |
| GET/POST | `/api/auth/[...nextauth]`              | Public  | NextAuth GitHub OAuth handler: sign-in, callback, session, sign-out  |
| GET      | `/api/auth/link-github`                | Session | Redirects to GitHub to link another GitHub account                   |
| GET      | `/api/auth/link-github/callback`       | Session | OAuth callback for a linked account (`code`, `state`)                |
| GET      | `/api/accounts`                        | Session | Linked GitHub accounts (the primary sign-in account is not included) |
| POST     | `/api/accounts/link`                   | Session | Starts linking another account; returns the GitHub URL to open       |
| DELETE   | `/api/accounts/{githubLogin}`          | Session | Unlinks a linked account (the primary account cannot be unlinked)    |
| GET      | `/api/user/github-accounts`            | Session | Linked GitHub accounts                                               |
| DELETE   | `/api/user/github-accounts/{githubId}` | Session | Removes a linked GitHub account                                      |

Sign-in callbacks are limited to 60 requests per 15 minutes per IP.

---

### Goals and milestones

| Method | Route                  | Auth    | Description                                    |
| ------ | ---------------------- | ------- | ---------------------------------------------- |
| GET    | `/api/goals`           | Session | Goals for the signed-in user                   |
| POST   | `/api/goals`           | Session | Create a goal                                  |
| PATCH  | `/api/goals/{id}`      | Session | Update a goal                                  |
| DELETE | `/api/goals/{id}`      | Session | Delete a goal                                  |
| GET    | `/api/goals/history`   | Session | Goal completion history                        |
| POST   | `/api/goals/sync`      | Session | Sync goal progress against live GitHub metrics |
| GET    | `/api/milestones`      | Session | Milestones for the signed-in user              |
| POST   | `/api/milestones`      | Session | Create a milestone                             |
| PATCH  | `/api/milestones/{id}` | Session | Update a milestone                             |
| DELETE | `/api/milestones/{id}` | Session | Delete a milestone                             |

#### Example: Create a goal

```json
POST /api/goals
{
  "title": "Weekly Commits",
  "target": 20,
  "unit": "commits"
}
```

Optional fields: `recurrence` (`none`, `weekly`, `monthly`), `deadline`, `category`, `repo`.

---

### Daily focus, notes and streak freezes

| Method | Route                | Auth    | Description                                         |
| ------ | -------------------- | ------- | --------------------------------------------------- |
| GET    | `/api/daily-focus`   | Session | Today's focus (`?date=YYYY-MM-DD` for another day)  |
| POST   | `/api/daily-focus`   | Session | Save the focus for a day                            |
| DELETE | `/api/daily-focus`   | Session | Clear the focus for a day (`?date=`)                |
| GET    | `/api/daily-note`    | Session | Today's note                                        |
| POST   | `/api/daily-note`    | Session | Save today's note                                   |
| GET    | `/api/streak/freeze` | Session | Whether a streak freeze is available (`?timezone=`) |
| POST   | `/api/streak/freeze` | Session | Use a streak freeze for today                       |
| DELETE | `/api/streak/freeze` | Session | Remove today's freeze                               |

---

### Metrics

All metrics routes need a session. Most accept `accountId` (a linked account, or an `org:` value from the dashboard account switcher). All of them except `/api/metrics/sponsors` and `/api/metrics/repos/{owner}/{name}/commits` skip the server cache when the request has `?refresh=1`, `?bypassCache=1`, `?sync=1` or the header `x-devtrack-cache-bypass: 1`.

| Method | Route                                       | Description                                                                            |
| ------ | ------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET    | `/api/metrics/contributions`                | Commit activity over time (`days`, or `from` and `to`; `repo`, `timezone`, `username`) |
| GET    | `/api/metrics/contributions/daily`          | One day's contributions (`date`, `timezone`)                                           |
| GET    | `/api/metrics/contributions/hourly`         | Hourly contribution breakdown (`days`, `timeZone`)                                     |
| GET    | `/api/metrics/streak`                       | Current and longest commit streak (`timezone`)                                         |
| GET    | `/api/metrics/prs`                          | PR summary: outcomes, merge time, reviews (`range=7d\|30d\|90d`, default `30d`)        |
| GET    | `/api/metrics/repos`                        | Top repositories by commit activity (`days`)                                           |
| GET    | `/api/metrics/repos/{owner}/{name}/commits` | Commit history for one repository                                                      |
| GET    | `/api/metrics/languages`                    | Language breakdown (`days`)                                                            |
| GET    | `/api/metrics/issues`                       | Issue open/close metrics                                                               |
| GET    | `/api/metrics/activity`                     | Recent activity feed (`limit`, `offset`)                                               |
| GET    | `/api/metrics/weekly-summary`               | Weekly activity summary (`timezone`)                                                   |
| GET    | `/api/metrics/ci`                           | CI build analytics (success and failure rate)                                          |
| GET    | `/api/metrics/discussions`                  | GitHub Discussions participation                                                       |
| GET    | `/api/metrics/achievements`                 | GitHub achievements unlocked                                                           |
| GET    | `/api/metrics/achievement-progress`         | Progress toward the next GitHub achievement tiers                                      |
| GET    | `/api/metrics/pinned-repos`                 | The user's pinned repositories                                                         |
| GET    | `/api/metrics/inactive-repos`               | Repositories with no recent commits (`days`)                                           |
| GET    | `/api/metrics/sponsors`                     | GitHub Sponsors data (`force=true` to resync)                                          |
| GET    | `/api/metrics/commit-times`                 | Weekday × hour commit heatmap (`timeZone`)                                             |
| GET    | `/api/metrics/productive-hours`             | Most productive coding hours (`days`, `from`, `to`, `repo`, `tz`)                      |
| GET    | `/api/metrics/diff-trend`                   | Lines added and removed per week in your top 3 repos (12 weeks)                        |
| GET    | `/api/metrics/consistency-score`            | Consistency score                                                                      |
| GET    | `/api/metrics/community-engagement`         | Community engagement score                                                             |
| GET    | `/api/metrics/compare`                      | Side-by-side comparison with another GitHub user (`username`)                          |
| GET    | `/api/metrics/coding-activity-insights`     | Coding activity patterns (`timeZone`)                                                  |
| GET    | `/api/metrics/repo-health`                  | Repository health scores (`days`)                                                      |
| GET    | `/api/metrics/repo-analytics`               | Analytics for one repository (`repo=owner/name`, required)                             |
| GET    | `/api/metrics/repo-explorer`                | Repository explorer data                                                               |
| GET    | `/api/metrics/devtrack-badges`              | DevTrack badges earned by the user                                                     |

---

### Notifications

| Method | Route                             | Auth    | Description                                               |
| ------ | --------------------------------- | ------- | --------------------------------------------------------- |
| GET    | `/api/notifications`              | Session | The 10 most recent notifications and the unread count     |
| PATCH  | `/api/notifications`              | Session | Mark all notifications as read                            |
| DELETE | `/api/notifications`              | Session | Delete all notifications                                  |
| PATCH  | `/api/notifications/{id}`         | Session | Mark one notification read or unread (`{ "read": true }`) |
| DELETE | `/api/notifications/{id}`         | Session | Delete one notification                                   |
| POST   | `/api/notifications/weekly`       | Session | Send your weekly summary to your own webhook URL now      |
| GET    | `/api/notifications/weekly`       | Cron    | Send weekly summaries to every user with a webhook URL    |
| GET    | `/api/notifications/discord-sync` | Cron    | Send Discord reminders to users with a Discord webhook    |

#### Example: GET /api/notifications

```json
{
  "notifications": [
    {
      "id": "123",
      "type": "info",
      "message": "You made 42 commits this week.",
      "read": false,
      "created_at": "2026-06-15T10:00:00Z"
    }
  ],
  "unreadCount": 1
}
```

---

### User settings and data

| Method | Route                             | Auth    | Description                                                             |
| ------ | --------------------------------- | ------- | ----------------------------------------------------------------------- |
| GET    | `/api/user/settings`              | Session | Current user settings                                                   |
| PATCH  | `/api/user/settings`              | Session | Update user settings                                                    |
| POST   | `/api/user/settings/discord-test` | Session | Send a test message to the saved Discord webhook                        |
| GET    | `/api/user/github-orgs`           | Session | GitHub organizations and whether each counts toward metrics             |
| PATCH  | `/api/user/github-orgs`           | Session | Include or exclude one organization (`{ "orgId", "includeInMetrics" }`) |
| GET    | `/api/user/orgs`                  | Session | Organizations across linked accounts, with the saved configuration      |
| POST   | `/api/user/orgs`                  | Session | Save the organization configuration (`{ "config": { ... } }`)           |
| GET    | `/api/user/pinned-repos/details`  | Session | Details for the user's pinned repositories                              |
| GET    | `/api/user/data-export`           | Session | Export your data as JSON (`?format=csv` for CSV). One export per hour   |
| DELETE | `/api/user/data-export`           | Session | Delete your account (body `{ "confirmText": "DELETE" }`)                |
| GET    | `/api/user/export`                | Session | Export your data as a ZIP archive. Shares the one-per-hour limit        |
| GET    | `/api/user/card/[spec]`           | Session | Your own share card as a PNG, drawn now. 20 a minute                    |

#### Example: GET /api/user/settings (abridged)

```json
{
  "github_login": "octocat",
  "is_public": true,
  "leaderboard_opt_in": true,
  "weekly_digest_opt_in": true,
  "timezone": "UTC",
  "discord_webhook_url": null,
  "public_widgets": ["streak", "contributions"],
  "preferred_locale": "en"
}
```

---

### Public profiles and users

| Method | Route                            | Auth    | Description                                                               |
| ------ | -------------------------------- | ------- | ------------------------------------------------------------------------- |
| GET    | `/api/public/{username}`         | Public  | Public profile data for a DevTrack user. 30 requests/min per IP           |
| GET    | `/api/public/privacy`            | Public  | Placeholder that returns a static message                                 |
| GET    | `/api/users/search`              | Session | Search DevTrack users by GitHub login (`q`, at least 2 characters)        |
| GET    | `/api/users/{login}/open-source` | Public  | Merged PRs into 1,000+ star repositories, grouped by owner (cached 5 min) |

`/api/public/{username}` only returns data for users with `is_public = true`, without the widgets they hide. Hiding contributions also leaves out `commits` in `repos` and empties `sparkline` in `spotlightRepos`.

---

### Leaderboard

| Method | Route                      | Auth                              | Description                                                                                                           |
| ------ | -------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/leaderboard`         | Public                            | Leaderboard rankings. 20 requests/min per IP                                                                          |
| GET    | `/api/leaderboard/me`      | Session                           | Whether your rank is ready: `ready`, `pending` or `private` (`?board=all\|month`). 30 requests/min per user           |
| GET    | `/api/score-preview`       | Public                            | Where any GitHub user would rank (`?user=`); powers the home-page score attack. 12 requests/min per IP, cached 30 min |
| GET    | `/api/leaderboard/refresh` | Cron                              | Rebuild the leaderboard cache                                                                                         |
| POST   | `/api/leaderboard/rebuild` | `x-devtrack-rebuild-token` header | Rebuild all three boards and store them in the `leaderboard_cache` table (`LEADERBOARD_REBUILD_TOKEN`)                |

#### Query parameters for GET /api/leaderboard

| Parameter | Description                                                    |
| --------- | -------------------------------------------------------------- |
| `period`  | `all` (default), `month` (season) or `week`                    |
| `lang`    | Filter by primary language. An unsupported value returns `400` |

The `x-devtrack-leaderboard-cache` response header says which cache answered. See [leaderboard-cache.md](./leaderboard-cache.md).

---

### Badges

| Method | Route                            | Auth   | Description                                                                               |
| ------ | -------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| GET    | `/api/badge/rank`                | Public | Pixel rank badge: rank, tier, score, level (`?user=`, optional `&board=all\|month\|week`) |
| GET    | `/api/badge/streak-shield`       | Public | Pixel streak badge: current and best streak, last seven days (`?user=`)                   |
| GET    | `/api/badge/commits`             | Public | Pixel commits-this-month badge (`?user=`)                                                 |
| GET    | `/api/badge/opensource`          | Public | Number of organizations whose 1,000+ star repos merged your PRs (`?user=`)                |
| GET    | `/api/badge/card/[login]/[spec]` | Public | A member's own share card as a PNG; the spec names its size, scene, accent and stats      |

See [BADGE_API.md](../BADGE_API.md) for embedding and caching, and [badge-rate-limits.md](./badge-rate-limits.md) for rate limits.

---

### AI features

| Method | Route                    | Auth    | Description                                                                                   |
| ------ | ------------------------ | ------- | --------------------------------------------------------------------------------------------- |
| GET    | `/api/personality`       | Session | AI Code Personality Report (`?refresh=`). 5 per hour per user                                 |
| GET    | `/api/ai-insights`       | Session | AI mentor insights (`type`, default `weekly_summary`; `accountId`). 5 per hour per user       |
| POST   | `/api/ai/roast`          | Session | AI roast or hype of your coding style (needs `GEMINI_API_KEY`)                                |
| POST   | `/api/ai/weekly-summary` | Session | AI weekly summary from the metrics in the request body (Anthropic). One per user per 24 hours |
| POST   | `/api/project-tutor`     | Session | AI Project Tutor (Groq). 20 per hour per user                                                 |

#### GET /api/personality

Runs deterministic scoring in `src/lib/personality-analysis.ts` to compute dimensions (working style, commit pattern, collaboration style, perfectionism score and more), then calls Groq for prose, an archetype name and a tagline.

If `GROQ_API_KEY` is not set, the deterministic report is returned on its own.

---

### CV / Career Intelligence

| Method | Route              | Auth    | Description                                                             |
| ------ | ------------------ | ------- | ----------------------------------------------------------------------- |
| GET    | `/api/cv/analyze`  | Session | The cached analysis (24 hours), or `404` when there is none             |
| POST   | `/api/cv/analyze`  | Session | Analyze GitHub activity for CV bullet points. 3 fresh analyses per hour |
| POST   | `/api/cv/generate` | Session | Generate CV content from GitHub data. 5 per hour                        |
| POST   | `/api/cv/export`   | Session | Export CV content (`format`: `pdf`, `markdown` or `json`)               |

---

### Jira integration

| Method | Route                                | Auth    | Description                                           |
| ------ | ------------------------------------ | ------- | ----------------------------------------------------- |
| GET    | `/api/integrations/jira`             | Session | Issues from the connected Jira account                |
| GET    | `/api/integrations/jira/credentials` | Session | Stored Jira connections (the token is never returned) |
| POST   | `/api/integrations/jira/credentials` | Session | Save Jira credentials (encrypted at rest)             |
| DELETE | `/api/integrations/jira/credentials` | Session | Remove Jira credentials                               |

---

### Webhooks

#### GitHub webhook

| Method | Route                  | Auth                    | Description                                                                                    |
| ------ | ---------------------- | ----------------------- | ---------------------------------------------------------------------------------------------- |
| POST   | `/api/webhooks/github` | `GITHUB_WEBHOOK_SECRET` | Receives GitHub `push` events; clears the pusher's metrics cache and revalidates their profile |

The endpoint checks the `X-Hub-Signature-256` signature with `GITHUB_WEBHOOK_SECRET`.

#### Custom webhooks

| Method | Route                                                     | Auth    | Description                                       |
| ------ | --------------------------------------------------------- | ------- | ------------------------------------------------- |
| GET    | `/api/webhooks/custom`                                    | Session | List your webhooks                                |
| POST   | `/api/webhooks/custom`                                    | Session | Create a webhook                                  |
| GET    | `/api/webhooks/custom/{id}`                               | Session | Webhook details and the 20 most recent deliveries |
| PATCH  | `/api/webhooks/custom/{id}`                               | Session | Update a webhook                                  |
| DELETE | `/api/webhooks/custom/{id}`                               | Session | Delete a webhook                                  |
| POST   | `/api/webhooks/custom/{id}/test`                          | Session | Send a test payload                               |
| POST   | `/api/webhooks/custom/{id}/rotate-secret`                 | Session | Rotate the signing secret                         |
| POST   | `/api/webhooks/custom/{id}/deliveries/{deliveryId}/retry` | Session | Retry a failed delivery                           |
| GET    | `/api/webhooks/activity-alerts`                           | Public  | List the activity alert event names               |
| POST   | `/api/webhooks/activity-alerts`                           | Session | Queue an activity alert event for your webhooks   |

Webhook target URLs are checked against SSRF (`src/lib/ssrf-protection.ts`) before delivery.

#### Dispatch

| Method | Route                            | Auth     | Description                                         |
| ------ | -------------------------------- | -------- | --------------------------------------------------- |
| POST   | `/api/webhooks/dispatch`         | Dispatch | Send a summary event for a given user               |
| POST   | `/api/webhooks/dispatch/metrics` | Dispatch | Send a `metrics.updated` event to a user's webhooks |

---

### Year in Code (Wrapped)

| Method | Route             | Auth    | Description                                                         |
| ------ | ----------------- | ------- | ------------------------------------------------------------------- |
| GET    | `/api/wrapped`    | Session | Year in Code data (`?year=`)                                        |
| GET    | `/api/wrapped/og` | Public  | Old share image link: redirects (308) to `/wrapped/opengraph-image` |

---

### Open Graph images

| Method | Route          | Auth   | Description                                                                                                              |
| ------ | -------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/og/user` | Public | Old profile image link: redirects (308) to `/u/{username}/opengraph-image`, or `/og/site.png` without a valid `username` |

---

### Contact and email

| Method | Route              | Auth        | Description                                                             |
| ------ | ------------------ | ----------- | ----------------------------------------------------------------------- |
| POST   | `/api/contact`     | Public      | Contact form, delivered with Resend. 3 submissions per hour per IP      |
| GET    | `/api/unsubscribe` | Signed link | Unsubscribe from the weekly digest (`uid`, `token` from the email link) |
| POST   | `/api/unsubscribe` | Signed link | One-click unsubscribe (RFC 8058), used by mail clients                  |

---

### Scheduled jobs (cron)

`.github/workflows/hourly-jobs.yml` calls these routes with `Authorization: Bearer <CRON_SECRET>`. Batched jobs stop after 20 seconds (`CRON_TIME_BUDGET_MS`), return `hasMore: true`, and the workflow calls them again.

| Method   | Route                             | Schedule (UTC)             | Description                                      |
| -------- | --------------------------------- | -------------------------- | ------------------------------------------------ |
| GET      | `/api/cron/goals-sync`            | 00:37, 06:37, 12:37, 18:37 | Sync goal progress from GitHub                   |
| GET      | `/api/notifications/weekly`       | 00:37                      | Weekly summaries to users' webhook URLs          |
| GET      | `/api/cron/open-source`           | 00:37                      | Collect merged PRs into 1,000+ star repositories |
| GET      | `/api/cron/gamification`          | 00:37                      | Rank snapshots, progress and season results      |
| GET      | `/api/sponsors/sync`              | 00:37                      | Sync GitHub Sponsors data                        |
| GET      | `/api/cron/weekly-digest`         | 09:13                      | Weekly digest emails (Resend)                    |
| GET      | `/api/notifications/discord-sync` | Every hour at :23          | Discord reminders                                |
| GET/POST | `/api/cron/sync`                  | Not scheduled              | Refresh GitHub achievements for linked accounts  |
| GET      | `/api/leaderboard/refresh`        | Not scheduled              | Rebuild the leaderboard cache                    |

---

### Admin

For the accounts in `ADMIN_GITHUB_IDS`. Everyone else gets a `404`, and so does every address other than the site's own in production. An admin whose GitHub sign-in is more than 24 hours old gets a `401` with `code: "sign_in_again"`. See [admin-panel.md](./admin-panel.md).

| Method | Route                             | Auth  | Description                                                                                                                                                                                                            |
| ------ | --------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/admin/players/{id}/hide`    | Admin | Take a player off every leaderboard. Body: `reason`, 5 to 500 characters. Admins can't be hidden. Logged                                                                                                               |
| POST   | `/api/admin/players/{id}/restore` | Admin | Undo it, going back to what the player had chosen. Body: `reason`. Admins can't restore themselves. Logged                                                                                                             |
| POST   | `/api/admin/players/bulk`         | Admin | Hide or restore 1 to 50 players, all or none, with the same rules. Body: `action` (`hide` or `restore`), `ids`, `reason`. Logged for each player                                                                       |
| POST   | `/api/admin/players/{id}/review`  | Admin | Mark a flagged player as checked, or not. Body: `checked`, optional `note`. Logged                                                                                                                                     |
| POST   | `/api/admin/views`                | Admin | Save filters of the players table for all admins. Body: `name`, `query`. Logged                                                                                                                                        |
| DELETE | `/api/admin/views/{id}`           | Admin | Delete a saved view. Logged                                                                                                                                                                                            |
| GET    | `/api/admin/export`               | Admin | The players table as CSV, with the same query parameters as `/admin/players`. Up to 5000 rows; the filename says when there are more. `403` when another site starts it. Logged                                        |
| GET    | `/api/admin/export/places`        | Admin | The places table as CSV, with the same query parameters as `/admin/places`. Same limits. Logged                                                                                                                        |
| POST   | `/api/admin/links`                | Admin | Create a short link. Body: `name`, `destination` (a page on this site), `source`, `medium`, `campaign`, `code` and an optional `note`. `400` lists the wrong fields in `errors`; `409` means the code is taken. Logged |
| POST   | `/api/admin/links/{code}/archive` | Admin | Stop counting a link's clicks. It still opens its page. No body. Logged                                                                                                                                                |
| POST   | `/api/admin/links/{code}/restore` | Admin | Count its clicks again. No body. Logged                                                                                                                                                                                |

---

### Internal

| Method | Route               | Auth                                   | Description                                                                                                            |
| ------ | ------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/public-page`  | Public                                 | Target of the proxy rewrite that serves cacheable public pages to signed-out visitors (`src/lib/public-page-cache.ts`) |
| GET    | `/api/debug/health` | `Authorization: Bearer <DEBUG_SECRET>` | Diagnostics. Returns `403` unless `ENABLE_DEBUG_ENDPOINT=true` and `DEBUG_SECRET` is set                               |

---

## OpenAPI Specification

DevTrack keeps an OpenAPI 3.1 specification in `public/openapi.yaml`. It powers the Swagger UI at `/api-docs`.

`pnpm api:generate` adds new routes and methods from `src/app/api` to the spec. `pnpm api:check` fails when the spec and the routes disagree; CI runs it on every pull request.

---

## Keeping Documentation Updated

When you add or change an API route:

1. Update the route implementation.
2. Run `pnpm api:generate` and fill in the summary and parameters it adds to `public/openapi.yaml`.
3. Check the endpoint in `/api-docs`.
4. Update this page.

---

## Error Responses

### Common Error Codes

| Status Code                 | Description                                                                             | Troubleshooting                                       |
| --------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `400 Bad Request`           | Invalid parameters or malformed JSON                                                    | Check the request body and required fields            |
| `401 Unauthorized`          | Missing or invalid authentication                                                       | Make sure the session cookie or bearer token is valid |
| `403 Forbidden`             | Not allowed, or a cross-site request (CSRF check)                                       | Check access to the resource and the `Origin` header  |
| `404 Not Found`             | Resource does not exist                                                                 | Check the URL and resource identifiers                |
| `409 Conflict`              | Resource already exists or state conflict                                               | Review the current state before retrying              |
| `429 Too Many Requests`     | Rate limit exceeded                                                                     | Wait for `Retry-After` seconds, then retry            |
| `500 Internal Server Error` | Server error                                                                            | Check the server logs                                 |
| `503 Service Unavailable`   | A dependency is missing or busy (for example AI keys, or the leaderboard is rebuilding) | Retry later                                           |

### Error Response Format

Error responses use this shape:

```json
{
  "error": "Error message describing what went wrong"
}
```

### Rate Limiting

| Scope                                               | Limit                                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `/api/metrics/*` and `/api/contact` (proxy)         | 60 requests/min per signed-in user, 10 requests/min per IP when signed out                                      |
| Sign-in callbacks                                   | 60 requests per 15 minutes per IP                                                                               |
| `/api/leaderboard`                                  | 20 requests/min per IP                                                                                          |
| `/api/public/{username}`                            | 30 requests/min per IP                                                                                          |
| `/api/score-preview`                                | 12 requests/min per IP                                                                                          |
| Streak and commits badges                           | 20 requests/min per IP, shared across the two; answers `200` with a message image                               |
| Open-source badge, Hall of Fame card and share card | 120 requests/min per IP, shared; answers `200` with a message image (the share card redirects to a general one) |
| `/api/contact`                                      | 3 submissions per hour per IP                                                                                   |
| AI and CV routes, data export                       | Per-user limits listed in the tables above                                                                      |
| GitHub API                                          | GitHub's own limits (5,000 requests/hour per token for REST)                                                    |

The proxy, leaderboard, public profile, AI and CV limits use Upstash Redis when it is configured and fall back to in-memory counters. The badge, score preview, contact and sign-in limits are always in-memory, so they count per server instance. Client IPs come from the header set by the proxy named in `TRUSTED_PROXY`. A `429` response includes a `Retry-After` header.

---

## Code Examples

### Authentication

Most endpoints need a NextAuth session cookie. On `https://devtrack.live` the cookie is `__Secure-next-auth.session-token`; on `http://localhost` it is `next-auth.session-token`. Copy its value from your browser after signing in.

#### JavaScript (Fetch)

```javascript
// Example: Get user goals (from a page on the same site)
async function getGoals() {
  const response = await fetch("https://devtrack.live/api/goals", {
    method: "GET",
    credentials: "include", // send the session cookie
    headers: {
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  return response.json();
}
```

#### Python (Requests)

```python
import requests

# Example: Get user goals
def get_goals():
    response = requests.get(
        'https://devtrack.live/api/goals',
        cookies={'__Secure-next-auth.session-token': 'your-session-token'}
    )

    if response.status_code != 200:
        raise Exception(f'HTTP error! status: {response.status_code}')

    return response.json()
```

#### cURL

```bash
# Example: Get user goals
curl -X GET 'https://devtrack.live/api/goals' \
  -H 'Content-Type: application/json' \
  --cookie '__Secure-next-auth.session-token=your-session-token'
```

### Goals API Examples

#### Create a Goal

**JavaScript:**

```javascript
async function createGoal(title, target, unit) {
  const response = await fetch("https://devtrack.live/api/goals", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: title,
      target: target,
      unit: unit,
    }),
  });

  return response.json();
}
```

**Python:**

```python
def create_goal(title, target, unit):
    response = requests.post(
        'https://devtrack.live/api/goals',
        cookies={'__Secure-next-auth.session-token': 'your-session-token'},
        json={
            'title': title,
            'target': target,
            'unit': unit
        }
    )
    return response.json()
```

**cURL:**

```bash
curl -X POST 'https://devtrack.live/api/goals' \
  -H 'Content-Type: application/json' \
  --cookie '__Secure-next-auth.session-token=your-session-token' \
  -d '{
    "title": "Weekly Commits",
    "target": 20,
    "unit": "commits"
  }'
```

### Metrics API Examples

#### Get Contribution Data

**JavaScript:**

```javascript
async function getContributions(days = 30) {
  const response = await fetch(
    `https://devtrack.live/api/metrics/contributions?days=${days}`,
    {
      method: "GET",
      credentials: "include",
    }
  );

  return response.json();
}
```

**Python:**

```python
def get_contributions(days=30):
    response = requests.get(
        f'https://devtrack.live/api/metrics/contributions?days={days}',
        cookies={'__Secure-next-auth.session-token': 'your-session-token'}
    )
    return response.json()
```

**cURL:**

```bash
curl -X GET 'https://devtrack.live/api/metrics/contributions?days=30' \
  --cookie '__Secure-next-auth.session-token=your-session-token'
```

### Public Profile API Examples

#### Get Public Profile

**JavaScript:**

```javascript
async function getPublicProfile(username) {
  const response = await fetch(`https://devtrack.live/api/public/${username}`, {
    method: "GET",
  });

  if (response.status === 404) {
    throw new Error("User not found or profile is private");
  }

  return response.json();
}
```

**Python:**

```python
def get_public_profile(username):
    response = requests.get(
        f'https://devtrack.live/api/public/{username}'
    )

    if response.status_code == 404:
        raise Exception('User not found or profile is private')

    return response.json()
```

**cURL:**

```bash
curl -X GET 'https://devtrack.live/api/public/username'
```
