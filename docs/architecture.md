# DevTrack Architecture

This page gives new contributors a map of how DevTrack's pages, API routes, database tables and external services work together. For a one-page summary, see [ARCHITECTURE.md](../ARCHITECTURE.md).

## System Overview

```mermaid
flowchart LR
  user["User browser"]
  host["Netlify deployment"]
  scheduler["GitHub Actions\nhourly-jobs.yml"]

  subgraph frontend["Next.js App Router pages"]
    landing["/"]
    dashboard["/dashboard/*"]
    settings["/dashboard/settings"]
    publicProfile["/u/[username]"]
    leaderboard["/leaderboard"]
    compare["/compare"]
    top["/top"]
    wrapped["/wrapped"]
    guides["/guides"]
    apiDocs["/api-docs"]
    widgets["Dashboard widgets"]
  end

  subgraph api["Next.js route handlers"]
    auth["/api/auth/*\nGitHub OAuth session, linked accounts"]
    metrics["/api/metrics/*\ncontributions, PRs, repos, streak,\nlanguages, achievements, CI,\nrepo health, commit times, ..."]
    goals["/api/goals/*, /api/milestones/*"]
    userSettings["/api/user/*\nsettings, orgs, export, account deletion"]
    notifications["/api/notifications/*"]
    publicApi["/api/public/[username]\npublic profile JSON"]
    leaderboardApi["/api/leaderboard/*\n/api/score-preview"]
    badges["/api/badge/*\nREADME badges"]
    ogRoutes["/api/og/user, /api/wrapped/og\nold image links, redirect"]
    aiRoutes["/api/personality, /api/ai/*,\n/api/ai-insights, /api/project-tutor"]
    cvRoutes["/api/cv/*"]
    webhooks["/api/webhooks/*\nGitHub and custom webhooks"]
    cron["/api/cron/* and other\nscheduled job routes"]
    publicPage["/api/public-page\nCDN copies for signed-out visitors"]
  end

  subgraph data["Supabase PostgreSQL"]
    users[("users\nuser_tokens")]
    accounts[("user_github_accounts")]
    goalsTable[("goals\ngoal_history\nmilestones")]
    snapshots[("metric_snapshots")]
    notificationsTable[("notifications")]
    achievements[("user_github_achievements")]
    gamification[("leaderboard_snapshots\nuser_progress\nseason_results")]
    oss[("open_source_contributions")]
    webhookTables[("webhook_configs\nwebhook_deliveries")]
    cache[("ai_insights\ncv_analyses\nleaderboard_cache")]
  end

  subgraph external["External services"]
    githubOAuth["GitHub OAuth"]
    githubApi["GitHub REST and GraphQL APIs"]
    discord["Discord webhooks (optional)"]
    ai["Groq, Anthropic, Gemini (optional)"]
    resend["Resend (optional email)"]
    redis["Upstash Redis (optional cache)"]
    sentry["Sentry (error monitoring)"]
  end

  user --> host
  host --> frontend
  dashboard --> widgets
  widgets --> metrics
  widgets --> goals
  widgets --> notifications
  settings --> userSettings
  publicProfile --> publicApi
  host --> publicPage
  scheduler --> cron

  auth --> githubOAuth
  auth --> users
  auth --> achievements
  metrics --> githubApi
  metrics --> accounts
  metrics --> redis
  goals --> goalsTable
  userSettings --> users
  userSettings --> accounts
  notifications --> notificationsTable
  notifications --> discord
  publicApi --> users
  leaderboardApi --> users
  leaderboardApi --> githubApi
  leaderboardApi --> redis
  badges --> gamification
  badges --> oss
  badges --> githubApi
  aiRoutes --> ai
  aiRoutes --> cache
  cvRoutes --> ai
  cvRoutes --> cache
  webhooks --> webhookTables
  cron --> users
  cron --> goalsTable
  cron --> gamification
  cron --> oss
  cron --> githubApi
  cron --> resend
  cron --> discord
  api --> sentry
```

## GitHub Activity Flow

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant NextAuth as NextAuth GitHub provider
  participant GitHub as GitHub OAuth/API
  participant API as Next.js API routes
  participant DB as Supabase PostgreSQL
  participant UI as Dashboard/Public Profile
  participant Jobs as GitHub Actions (hourly-jobs.yml)

  User->>NextAuth: Sign in with GitHub
  NextAuth->>GitHub: OAuth authorization
  GitHub-->>NextAuth: Access token and profile
  NextAuth->>DB: Upsert users row, store encrypted token in user_tokens
  NextAuth->>DB: Best-effort achievement sync
  User->>UI: Open dashboard
  UI->>API: Fetch metrics and settings
  API->>DB: Resolve DevTrack user and linked GitHub accounts
  API->>GitHub: Fetch commits, PRs, repos, discussions, org data (cached)
  API-->>UI: Return widget data
  Jobs->>API: Call scheduled routes with Bearer CRON_SECRET
  API->>GitHub: Goal progress, open-source PRs, sponsors
  API->>DB: Store goals, rank snapshots, progress, season results
```

Scheduled jobs run from `.github/workflows/hourly-jobs.yml`, which calls the job routes on the production domain with `Authorization: Bearer <CRON_SECRET>`. Netlify's edge drops a response that sends nothing for 30 seconds, so batched jobs stop after 20 seconds (`CRON_TIME_BUDGET_MS` in `src/lib/cron-time-budget.ts`), return `hasMore: true`, and the workflow calls them again. The schedule is listed in [api.md](./api.md#scheduled-jobs-cron).

## Frontend

DevTrack uses the Next.js App Router under `src/app`.

| Area                | Files                                                                                  | Purpose                                                        |
| ------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Landing             | `src/app/page.tsx`, `src/components/landing/arcade/*`                                  | 3D arcade landing: score lookup, tiers, duel, leaderboard, FAQ |
| Auth                | `src/app/auth/signin/page.tsx`, `src/app/auth/layout.tsx`                              | GitHub sign-in UI                                              |
| Dashboard           | `src/app/dashboard/page.tsx`, `src/app/dashboard/layout.tsx`                           | Signed-in HQ                                                   |
| Dashboard pages     | `src/app/dashboard/{activity,pull-requests,repositories,goals}/page.tsx`               | Activity, pull requests, repositories, goals                   |
| Settings            | `src/app/dashboard/settings/page.tsx`                                                  | Profile visibility, leaderboard, Discord, webhooks, language   |
| Public profile      | `src/app/u/[username]/(profile)/page.tsx`                                              | Player card for members and any GitHub user                    |
| Repo views          | `src/app/dashboard/repo-health/page.tsx`, `src/app/dashboard/repo-comparison/page.tsx` | Repository health and comparison                               |
| AI Personality      | `src/app/dashboard/personality/page.tsx`                                               | AI Code Personality Report                                     |
| Career Intelligence | `src/app/dashboard/career-intelligence/page.tsx`                                       | Contribution analysis and CV generation                        |
| Project Tutor       | `src/app/dashboard/project-tutor/page.tsx`                                             | AI tutor for a repository                                      |
| Leaderboard         | `src/app/leaderboard/page.tsx`                                                         | Public leaderboard: podium, seasons, climbers, sponsor slot    |
| Year in Code        | `src/app/wrapped/page.tsx`                                                             | Year-in-review as a run of levels, with a share card           |
| Duels               | `src/app/compare/page.tsx`, `src/app/compare/[users]/page.tsx`                         | Any two GitHub users, round by round, with a share card        |
| Top developers      | `src/app/top/*`                                                                        | Most-followed developers by language and by country            |
| Guides              | `src/app/guides/*`, `src/content/guides.tsx`                                           | SEO/AEO guides with FAQ structured data                        |
| API docs            | `src/app/api-docs/page.tsx`                                                            | Swagger UI for `public/openapi.yaml`                           |

The dashboard pages are composed from widgets registered in `src/components/dashboard/widgets.tsx` (`slot()` adds the error boundary, lazy loading and accessible region). Widgets call focused API routes rather than sharing a large client-side data store. The menu lives in `src/components/shell/nav.ts`.

Share images (`opengraph-image` routes, `/og/site.png`) are drawn by `src/lib/og/card-response.tsx` from the layouts in `src/lib/gamification/share-card.tsx`, `duel-card.tsx` and `src/lib/og/site-card.tsx`. Cards members put together themselves (`src/components/profile/CardStudio.tsx`) come from `/api/badge/card/<login>/<spec>`; `src/lib/gamification/card-spec.ts` gives each one a single address. The studio's Download button uses `/api/user/card/<spec>`, which draws the signed-in member's card without a cache, so the file matches the preview. The studio draws its preview with the same `share-card.tsx`. The block pictures behind them are files in `public/og/art/`; `node scripts/generate-share-art.mjs [names]` redraws them, `--thumbs` redraws the studio's small pictures and `--guest-card` redraws `public/og/whats-this-devs-score.png`. The pictures in the weekly email, on the unsubscribe page and in Discord messages are in `public/email/` and come from `node scripts/generate-email-art.mjs [names]`; sent emails point at those files, so a new look gets new names. The renderer only reads TrueType, so `public/fonts/jersey-10.ttf` and `chakra-petch-600.ttf` are the site's own woff2 fonts converted with fontTools.

UI text is translated into `en`, `es`, `hi` and `pt-BR` (`messages/*.json`, `src/i18n/`). The site is dark only.

## Request pipeline (`src/proxy.ts`)

Next.js 16 runs `src/proxy.ts` (formerly middleware) before every request. It:

- sets the Content-Security-Policy nonce
- redirects host aliases (`*.netlify.app`, `*.vercel.app`) to the canonical domain in production (`src/lib/canonical-host.ts`)
- checks CSRF on state-changing API requests (`src/lib/csrf.ts`)
- rate limits `/api/metrics/*`, `/api/contact` and sign-in callbacks
- rewrites signed-out requests for public pages to `/api/public-page`, which returns a CDN-cacheable copy (see [caching.md](./caching.md))

## API Routes

Route handlers live in `src/app/api`. There are about 100 routes; [api.md](./api.md) lists each one with its method and authentication.

| Route group                                                                                         | Responsibility                                                                          |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `/api/auth/*`, `/api/accounts/*`                                                                    | GitHub OAuth through NextAuth, JWT sessions, user upsert, linking extra GitHub accounts |
| `/api/metrics/*`                                                                                    | About 30 GitHub-derived dashboard metrics                                               |
| `/api/goals/*`, `/api/milestones/*`                                                                 | Goal CRUD, history and GitHub-backed progress sync; personal milestones                 |
| `/api/daily-focus`, `/api/daily-note`, `/api/streak/freeze`                                         | Daily focus, daily note, streak freezes                                                 |
| `/api/user/*`                                                                                       | Settings, organizations, pinned repo details, data export, account deletion             |
| `/api/notifications/*`                                                                              | Notification feed, weekly webhook summaries, Discord reminders                          |
| `/api/public/[username]`, `/api/users/*`                                                            | Public profile data, user search, open-source contributions                             |
| `/api/leaderboard/*`, `/api/score-preview`                                                          | Leaderboard, rebuild endpoints, "where would I rank" preview                            |
| `/api/badge/*`                                                                                      | README badges: rank, streak, commits, open source, Hall of Fame, share cards            |
| `/api/og/user`, `/api/wrapped/og`                                                                   | Old share image links; redirect to the live `opengraph-image` cards                     |
| `/api/wrapped`                                                                                      | Year in Code data                                                                       |
| `/api/personality`, `/api/ai-insights`                                                              | AI Code Personality Report and AI mentor insights (Groq, with deterministic fallbacks)  |
| `/api/ai/roast`, `/api/ai/weekly-summary`                                                           | AI roast/hype (Gemini) and AI weekly summary (Anthropic)                                |
| `/api/project-tutor`                                                                                | AI Project Tutor (Groq)                                                                 |
| `/api/cv/*`                                                                                         | CV analysis, generation and export                                                      |
| `/api/integrations/jira/*`                                                                          | Jira credentials and issues                                                             |
| `/api/webhooks/github`                                                                              | GitHub push webhook: clears the user's metrics cache and revalidates their profile      |
| `/api/webhooks/custom/*`, `/api/webhooks/dispatch*`, `/api/webhooks/activity-alerts`                | User-configured outbound webhooks and their dispatch                                    |
| `/api/cron/*`, `/api/sponsors/sync`, `/api/notifications/weekly`, `/api/notifications/discord-sync` | Scheduled jobs, protected by `CRON_SECRET`                                              |
| `/api/contact`, `/api/unsubscribe`                                                                  | Contact form (Resend) and weekly digest unsubscribe                                     |
| `/api/public-page`                                                                                  | Cacheable copies of public pages for signed-out visitors                                |

Most authenticated routes read the NextAuth session with `getServerSession` (`src/lib/server-session.ts`), resolve the DevTrack user with `resolveAppUser()` from `src/lib/resolve-user.ts`, then use the server-side Supabase admin client from `src/lib/supabase.ts`.

## Database

Supabase PostgreSQL is the primary datastore. The baseline schema is `supabase/schema.sql` (identical to `supabase/migrations/20261011000000_canonical_schema.sql`); later changes are separate files in `supabase/migrations/`. See [supabase/README.md](../supabase/README.md).

```mermaid
erDiagram
  users ||--o{ user_github_accounts : links
  users ||--o| user_tokens : stores
  users ||--o{ goals : owns
  users ||--o{ goal_history : records
  users ||--o{ metric_snapshots : captures
  users ||--o{ notifications : receives
  users ||--o{ streak_freezes : uses
  users ||--o| user_github_achievements : syncs
  users ||--o{ daily_notes : writes
  users ||--o{ webhook_configs : owns
  users ||--o{ milestones : owns
  users ||--o{ leaderboard_snapshots : ranked
  users ||--o| user_progress : levels
  users ||--o{ open_source_contributions : merged
  webhook_configs ||--o{ webhook_deliveries : records
  goals ||--o{ goal_history : rolls_up

  users {
    text id PK
    text github_id
    text github_login
    boolean is_public
    boolean leaderboard_opt_in
    text[] pinned_repos
    jsonb public_widgets
    text timezone
  }

  user_github_accounts {
    text id PK
    text user_id FK
    text github_id
    text github_login
    text access_token_encrypted
  }

  goals {
    text id PK
    text user_id FK
    text title
    integer target
    integer current
    text unit
    text recurrence
    timestamptz deadline
  }

  metric_snapshots {
    text id PK
    text user_id FK
    integer commits
    integer prs_open
    integer prs_merged
    integer issues_closed
  }

  notifications {
    text id PK
    text user_id FK
    text type
    text message
    boolean read
  }

  milestones {
    uuid id PK
    text user_id FK
    text title
    integer target_value
    integer current_value
    date target_date
  }

  leaderboard_snapshots {
    text user_id FK
    text period
    date captured_on
    integer rank
    integer score_v2
    text tier
  }

  user_progress {
    text user_id PK
    bigint xp
    integer level
    text best_tier
    integer best_rank
  }

  open_source_contributions {
    text user_id FK
    text repo
    text owner
    integer stars
    integer merged_prs
  }
```

The diagram is simplified. Tables for AI insights, CV analyses, Jira credentials, organizations, sponsors, data export audit and the leaderboard cache are omitted. Some tables from removed features (collaboration rooms, local coding time, WakaTime) are still in the schema; apart from the data export, nothing reads them.

## Components

Components in `src/components/` are organized by feature:

| Directory                             | Contents                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/components/dashboard/`           | `widgets.tsx` registry, `StatStrip` HUD, `BoardWelcome`, `WrappedSpotlight`, `WidgetRegion`                                                                              |
| `src/components/shell/`               | `AppShell` (sidebar menu, player chip, lookup), `MobileTabBar`, `nav.ts`, `PageHeader`                                                                                   |
| `src/components/gamification/`        | `RankCard`, `TierBadge`, `XpBar`, `LevelChip`, `LevelUpCelebration`, `NextTierQuest`, `ScoreHistoryCard`                                                                 |
| `src/components/buddy/`               | Bit the mascot (`Buddy`, `PixelSprite`, `sprites.ts`) and `PixelLoader`                                                                                                  |
| `src/components/pixel/`               | `PixelArt` icons                                                                                                                                                         |
| `src/components/profile/`             | `PlayerCard`, `CardStudio`, `GuestProfileView`, `ClaimProfileButton`                                                                                                     |
| `src/components/compare/`             | `DuelRounds`, `RematchForm`                                                                                                                                              |
| `src/components/top/`                 | `TopBoardView`, `PickScreen` (the languages or the countries on one screen), and `BitGuide`: Bit jumps onto what is pressed and leads the way to the lists               |
| `src/components/leaderboard/`         | `LeaderboardFilters`, `Podium`                                                                                                                                           |
| `src/components/career-intelligence/` | `CareerIntelligence`, `ContributionAnalysisPanel`, `ResumePreview`, `RoleSelector`, `ExportPanel`                                                                        |
| `src/components/personality/`         | `PersonalityReport`                                                                                                                                                      |
| `src/components/repo-health/`         | `RepoHealthCard`, `RepoHealthGauge`, `RepoHealthRadar`, `RepoHealthInsights`, `RepoHealthExplorer`                                                                       |
| `src/components/repo-analytics/`      | `RepoAnalyticsExplorer`, `RepoAnalyticsSheet`, `RepoCard`, `RepoCarousel`, `ContributorStats`                                                                            |
| `src/components/landing/arcade/`      | `ArcadeLanding` (sections), `LandingStage` and `stage/` (three.js scene behind them), `Hero`, `ScoreAttack`, `Gameplay`, `HiScoreBoard`, `Flex` (power-ups), `Community` |
| `src/components/webhook/`             | `WebhookManager`                                                                                                                                                         |
| `src/components/ui/`                  | Primitives: `button`, `card`, `badge`, `progress`, `select`, `tabs`, `skeleton`, `textarea`, `copy-feedback`                                                             |
| `src/components/*.tsx`                | Shared widget components used on the dashboard and public profile                                                                                                        |

Key shared components include `AIMentorWidget`, `ContributionGraph`, `ContributionHeatmap`, `StreakTracker`, `PRMetrics`, `GoalTracker`, `MilestonePlanner`, `WeeklySummaryCard`, `PersonalRecords`, `ConsistencyScoreWidget`, `ProductiveHoursWidget`, `InactiveRepositoriesCard`, `NotificationBell` and `DailyNoteWidget`.

Copy-to-clipboard buttons share one behaviour: the `useCopyToClipboard` hook (`src/hooks/useCopyToClipboard.ts`) writes the text, falling back to a hidden textarea where the Clipboard API is missing, and reports failure so the caller can show an error. `CopyFeedback` (`src/components/ui/copy-feedback.tsx`) renders the button contents: a copy icon that turns into a checkmark with a "Copied!" label for two seconds. Use both for any new copy action.

## Lib Utilities

Key files in `src/lib/`:

| File                                   | Purpose                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| `auth.ts`                              | NextAuth config, GitHub scopes, user upsert and token storage on sign-in               |
| `server-session.ts`                    | `getServerSession()` wrapper used by route handlers                                    |
| `resolve-user.ts`                      | Resolve a NextAuth session to the DevTrack Supabase user                               |
| `supabase.ts`                          | Supabase admin client (server-only)                                                    |
| `github-request.ts`                    | Every GitHub API call: response cache, shared in-flight requests, rate-limit cooldowns |
| `github-app.ts`                        | Optional GitHub App installation token for server-side GitHub calls                    |
| `github.ts`, `github-accounts.ts`      | GitHub API helpers and multi-account helpers                                           |
| `metrics-cache.ts`                     | Two-tier (memory + Redis) TTL cache with the `withMetricsCache` helper                 |
| `leaderboard.ts`                       | Leaderboard build and caching                                                          |
| `public-page-cache.ts`                 | Which public pages are served from the CDN to signed-out visitors, and for how long    |
| `ai-cache.ts`                          | Caches AI answers by a hash of the exact model request                                 |
| `rate-limit.ts`                        | Client IP (`TRUSTED_PROXY`) and shared rate-limit helpers                              |
| `cron-auth.ts`                         | `validateCronRequest()`: the `CRON_SECRET` check for scheduled routes                  |
| `cron-batch.ts`, `cron-time-budget.ts` | Batching and the 20-second budget for scheduled jobs                                   |
| `deploy-env.ts`                        | Production detection (`DEPLOY_ENV=production` or `VERCEL_ENV=production`)              |
| `gamification/*`                       | Score v2, tiers, XP/levels, rank snapshots, badges and share cards                     |
| `guest-profile.ts`                     | Player cards and estimated ranks for any GitHub user (one GraphQL call)                |
| `duel.ts`, `duel-data.ts`              | Duel rounds, scoring and fighter data                                                  |
| `top-developers.ts`                    | Top developers by language and country (cached daily)                                  |
| `open-source-contributions.ts`         | Merged PRs into 1,000+ star repositories                                               |
| `indexnow.ts`                          | Notifies search engines when a profile goes public                                     |
| `canonical-host.ts`                    | Redirects `*.netlify.app` and `*.vercel.app` aliases to the domain                     |
| `personality-analysis.ts`              | Deterministic personality dimension scoring from GitHub metrics                        |
| `ai-mentor.ts`, `ai-prompts.ts`        | AI mentor prompts and shared prompt templates                                          |
| `cv/`                                  | CV generation: AI generator, classifier, GitHub data fetcher, prompts, rate limit      |
| `jira-utils.ts`                        | Jira credential encryption and API helpers                                             |
| `webhooks.ts`                          | Custom webhook HMAC signing and dispatch                                               |
| `ssrf-protection.ts`                   | DNS-based SSRF checks for custom webhook URLs                                          |
| `csrf.ts`                              | Origin/Referer checks for state-changing API requests                                  |
| `sanitize.ts`                          | Input sanitization helpers                                                             |
| `crypto.ts`                            | AES-256-GCM encryption and decryption for stored tokens                                |
| `repo-health.ts`                       | Repository health score calculation                                                    |

## External Services

| Service                  | Used by                                                | Notes                                                                                      |
| ------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| GitHub OAuth             | NextAuth provider in `src/lib/auth.ts`                 | Sign-in and access tokens                                                                  |
| GitHub REST/GraphQL APIs | `src/lib/github-request.ts` and its callers            | Commits, PRs, repos, achievements, discussions, orgs and profile data                      |
| Netlify                  | App hosting (Open Source plan)                         | Runs pages and route handlers; deployed by the "Deploy to Netlify" GitHub Actions workflow |
| GitHub Actions           | `.github/workflows/hourly-jobs.yml`                    | Calls the scheduled job routes                                                             |
| Supabase                 | Database                                               | Users, preferences, linked accounts, goals, notifications, gamification and cached data    |
| Upstash Redis            | `metrics-cache.ts`, `github-request.ts`, rate limits   | Optional shared cache; the app works without it                                            |
| Sentry                   | `sentry.*.config.ts`, `src/instrumentation*.ts`        | Error monitoring                                                                           |
| Discord                  | Notification settings                                  | Optional webhook delivery for reminders                                                    |
| Groq                     | Personality, AI insights, project tutor, CV generation | Optional                                                                                   |
| Anthropic                | `/api/ai/weekly-summary`                               | Optional                                                                                   |
| Gemini                   | `/api/ai/roast`                                        | Optional                                                                                   |
| Resend                   | `/api/contact`, `/api/cron/weekly-digest`              | Contact form and weekly digest emails                                                      |

## Operational Notes

- The user's GitHub OAuth token is held in the NextAuth JWT session. It is also stored AES-256-GCM encrypted in `user_tokens` for background jobs, and linked account tokens are encrypted in `user_github_accounts`, all with `ENCRYPTION_KEY`.
- GitHub calls go through `githubRequest()`, which caches responses per credential and backs off on rate limits. The underlying `fetch` uses `cache: "no-store"`, so Next.js never caches responses tied to one user's token.
- Metrics routes use `withMetricsCache` from `src/lib/metrics-cache.ts`. It checks in-process memory first, then Upstash Redis when configured.
- Public profile data is gated by `users.is_public` and rate limited in `/api/public/[username]`.
- Scheduled jobs are protected by `CRON_SECRET` (`src/lib/cron-auth.ts`), which fails closed when unset.
- Custom webhook URLs are checked against SSRF (`src/lib/ssrf-protection.ts`) before dispatch.
- Server-only Supabase access goes through `supabaseAdmin`. Browser code never gets the service role key.
