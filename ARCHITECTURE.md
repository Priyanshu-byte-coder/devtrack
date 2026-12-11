# Architecture

DevTrack turns GitHub activity into a game: a score, tiers, XP and levels, a global leaderboard with seasons, duels and player cards for any GitHub user, on top of a developer dashboard. It is built with Next.js (App Router), TypeScript, Tailwind CSS, Supabase and NextAuth.js, and runs on Netlify.

This page is a short overview. The full map, with diagrams, route groups, database tables and services, is in [docs/architecture.md](./docs/architecture.md).

## Key pieces

- GitHub OAuth via NextAuth.js for sign-in and access tokens
- About 100 route handlers under `src/app/api/` ([API reference](./docs/api.md))
- Supabase PostgreSQL for users, goals, notifications, gamification snapshots and cached AI results
- A gamification layer (`src/lib/gamification/`) with a daily job that snapshots ranks and progress
- Scheduled jobs called by GitHub Actions (`.github/workflows/hourly-jobs.yml`) with `Authorization: Bearer <CRON_SECRET>`
- Optional Upstash Redis for caching and rate limits shared across instances ([caching](./docs/caching.md))
- Optional AI providers: Groq (personality report, AI insights, project tutor, CV), Anthropic (weekly summary), Gemini (roast)
- Sentry for error monitoring

## Folder layout

```
devtrack/
├── src/
│   ├── app/                    # Next.js App Router pages and route handlers
│   │   ├── api/                # Route handlers
│   │   ├── dashboard/          # Signed-in app: HQ, activity, PRs, repos, goals,
│   │   │                       # AI tools, settings
│   │   ├── leaderboard/        # Public leaderboard (podium, seasons, climbers)
│   │   ├── compare/            # Duels: hub and /compare/<a>-vs-<b>
│   │   ├── u/[username]/       # Player cards (members and any GitHub user)
│   │   ├── top/                # Top developers by language and country
│   │   ├── wrapped/            # Year in Code
│   │   ├── guides/             # SEO/AEO guides (content in src/content/)
│   │   ├── claim/ sponsor/ terms/ privacy-policy/ auth/ ...
│   │   ├── sitemap.ts robots.ts
│   │   └── page.tsx            # Arcade landing page
│   ├── components/             # React components, by feature
│   ├── content/                # Guide content
│   ├── hooks/                  # Custom React hooks
│   ├── i18n/                   # Locales: en, es, hi, pt-BR (strings in messages/)
│   ├── lib/                    # Server-side utilities and service clients
│   │   └── gamification/       # Scoring, tiers, ranks, badges, share cards
│   ├── proxy.ts                # Next.js 16 proxy: CSP nonce, rate limits, CSRF,
│   │                           # canonical-domain redirect, public page caching
│   └── types/                  # TypeScript types
├── supabase/
│   ├── schema.sql              # Baseline schema
│   └── migrations/             # Baseline plus later migrations
└── public/
    └── openapi.yaml            # OpenAPI 3.1 spec, shown at /api-docs
```

## Request flow

```
Browser → src/proxy.ts → page or route handler → GitHub REST/GraphQL API (user's OAuth token)
                                               → Supabase (server-side admin client)
                                               → Upstash Redis (optional cache)
                                               → Groq / Anthropic / Gemini (optional)
```

Route handlers read the NextAuth session, resolve the DevTrack user with `src/lib/resolve-user.ts`, and query Supabase with the server-side admin client. GitHub calls go through `src/lib/github-request.ts`, which caches responses per token and backs off on rate limits.

## Environment variables

See [`.env.example`](./.env.example) for every variable with a description, and [docs/self-hosting.md](./docs/self-hosting.md) for running your own instance.
