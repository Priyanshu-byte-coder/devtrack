# DevTrack Self-Hosting Guide

DevTrack is a Next.js app backed by Supabase. You can run it anywhere Node.js 22 or Docker runs and point it at a free Supabase project. devtrack.live itself runs on Netlify.

Choose a deployment method:

- [Method 1: Docker (Recommended)](#1-docker-recommended)
- [Method 2: Railway](#2-railway)
- [Method 3: Render](#3-render)
- [Method 4: Netlify](#4-netlify)
- [Method 5: Vercel](#5-vercel)

Whichever you pick, also set up the [scheduled jobs](#runtime-and-scheduled-jobs).

---

## 🔑 Prerequisites & Environment Variables

Before deploying, you need to set up two external services: **Supabase** (Database) and **GitHub** (Authentication).

### 1. Database Setup (Supabase)

DevTrack uses `@supabase/supabase-js` which relies on the Supabase REST API, so a standard raw PostgreSQL container won't work out of the box. The easiest path is to use Supabase Cloud:

1. Create a free project at [supabase.com](https://supabase.com).
2. Go to **SQL Editor -> New Query**, paste the contents of `supabase/schema.sql` from this repository, and run it.
3. Run each later file in `supabase/migrations/` (newer than `20261011000000_canonical_schema.sql`) one at a time, in filename order. They add the leaderboard snapshots, XP and seasons, open-source contributions and newer column rules. The [database guide](../supabase/README.md#migrations-after-the-baseline) lists each one.
4. Go to **Project Settings -> API** to get your URL and Keys.

#### Recommended: rehearse schema changes on a Neon branch

DevTrack's production data layer is Supabase, but the schema itself is plain PostgreSQL. [Neon](https://neon.tech) is a good fit for the **staging step** that the [database adoption guide](../supabase/README.md) asks for before you touch a live installation. Its instant branches and scale-to-zero billing make a throwaway copy cheap:

1. Create a Neon project and a branch for the rehearsal. Restore your snapshot into it, or start empty for a new install.
2. Create the roles the schema expects: `CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;`.
3. Run `supabase/schema.sql` inside one transaction, then each later file in `supabase/migrations/` in version order.
4. Check constraints, grants and data adoption (see steps 2-4 of the adoption guide), then delete the branch.
5. Apply the reviewed SQL to your Supabase database.

This does **not** replace Supabase at runtime: the app still talks to the Supabase REST API (see above). Using a plain PostgreSQL host as the live database would need a PostgREST-compatible layer, which is not supported today.

### 2. GitHub OAuth App Setup

1. Go to [GitHub Developer Settings -> OAuth Apps](https://github.com/settings/applications/new).
2. Set the **Homepage URL** to your deployment URL (e.g., `https://devtrack.my-domain.com`).
3. Set the **Authorization callback URLs** to `<YOUR_URL>/api/auth/callback/github` and `<YOUR_URL>/api/auth/link-github/callback` (the second is required for linking a secondary GitHub account).
4. Generate a new Client Secret and save both the Client ID and Client Secret.

### Environment Variables Reference

The variables a production instance usually needs. [DEVELOPMENT.md](../DEVELOPMENT.md#environment-variable-reference) lists every optional one.

| Variable                                             | Required?                | Description                                                                                                                                               | Example                          |
| ---------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                           | Yes                      | Supabase Project URL                                                                                                                                      | `https://xyz.supabase.co`        |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                      | Yes                      | Supabase `anon` public key                                                                                                                                | `eyJhbG...`                      |
| `SUPABASE_SERVICE_ROLE_KEY`                          | Yes                      | Supabase `service_role` secret key — **never expose client-side**                                                                                         | `eyJhbG...`                      |
| `NEXTAUTH_URL`                                       | Yes                      | The canonical URL of your deployed app, no trailing slash                                                                                                 | `https://devtrack.my-domain.com` |
| `NEXTAUTH_SECRET`                                    | Yes                      | Random 32-byte base64 string                                                                                                                              | Run `openssl rand -base64 32`    |
| `GITHUB_ID`                                          | Yes                      | GitHub OAuth Client ID                                                                                                                                    | `Ov23...`                        |
| `GITHUB_SECRET`                                      | Yes                      | GitHub OAuth Client Secret                                                                                                                                | `458e...`                        |
| `ENCRYPTION_KEY`                                     | Yes                      | 64 hex chars (32 bytes) for AES-256-GCM OAuth token encryption. Keep it stable: changing it makes stored tokens unreadable                                | Run `openssl rand -hex 32`       |
| `ENCRYPTION_KEY_PREVIOUS`                            | Optional                 | Previous 64 hex char key tried as a fallback during `ENCRYPTION_KEY` rotation                                                                             | Old `ENCRYPTION_KEY` value       |
| `CRON_SECRET`                                        | Yes                      | Bearer token for the scheduled job routes — required in all environments                                                                                  | Run `openssl rand -hex 32`       |
| `NEXT_PUBLIC_APP_URL`                                | Optional                 | Public origin, if it differs from `NEXTAUTH_URL`. A build argument in Docker                                                                              | `https://devtrack.my-domain.com` |
| `TRUSTED_PROXY`                                      | Recommended              | Whose client-IP header to trust for rate limiting: `vercel`, `netlify`, `cloudflare` or `none`. Use `none` without such a proxy                           | `netlify`                        |
| `DEPLOY_ENV`                                         | Optional                 | `production` marks the live site off Vercel: redirects `*.netlify.app`/`*.vercel.app` pages to `NEXTAUTH_URL`'s host and loads analytics (see note below) | `production`                     |
| `GITHUB_TOKEN`                                       | Optional                 | GitHub Personal Access Token for server-side calls (badges, leaderboard, jobs). Raises rate limits                                                        | `ghp_...`                        |
| `GITHUB_WEBHOOK_SECRET`                              | Optional                 | HMAC secret for verifying GitHub push webhook payloads                                                                                                    | Run `openssl rand -hex 32`       |
| `RESEND_API_KEY`                                     | Optional                 | Resend API key for contact form and weekly digest emails                                                                                                  | `re_...`                         |
| `RESEND_FROM_EMAIL`                                  | Optional                 | From address for outbound emails, on a domain verified in Resend                                                                                          | `DevTrack <noreply@example.com>` |
| `CONTACT_TO_EMAIL`                                   | Optional                 | Delivery address for contact form submissions                                                                                                             | `you@example.com`                |
| `GROQ_API_KEY`                                       | Optional                 | Groq API key for AI insights, AI Resume, AI Personality and Project Tutor                                                                                 | `gsk_...`                        |
| `GEMINI_API_KEY`                                     | Optional                 | Gemini key for roast/hype                                                                                                                                 | Provider-issued secret           |
| `ANTHROPIC_API_KEY`                                  | Optional                 | Anthropic API key for AI weekly summary generation                                                                                                        | `sk-ant-...`                     |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Required for AI features | Upstash Redis for shared caches, GitHub cooldowns and AI quotas. In production, AI routes return 503 without it                                           | `https://...upstash.io`          |
| `NEXT_PUBLIC_SENTRY_DSN`                             | Optional                 | Sentry error monitoring. Without it nothing is sent                                                                                                       | `https://...ingest.sentry.io/..` |
| `LEADERBOARD_REBUILD_TOKEN`                          | Optional                 | Auth token for the `/api/leaderboard/rebuild` endpoint                                                                                                    | Run `openssl rand -hex 32`       |
| `LEADERBOARD_USER_CONCURRENCY`                       | Optional                 | Concurrent user fetches during leaderboard builds (default: `5`)                                                                                          | `5`                              |
| `ALLOWED_ORIGINS`                                    | Optional                 | Comma-separated extra origins allowed for CSRF validation                                                                                                 | `https://staging.example.com`    |

Optional keys in `.env.example` are commented out. Uncomment only the ones you use (a placeholder value counts as a real key), and set `TRUSTED_PROXY` to match your host.

**Analytics on your own instance:** when `DEPLOY_ENV=production` or `VERCEL_ENV=production`, the app adds the Microsoft Clarity script, but it only reports when the page is served from devtrack.live. Your instance sends nothing to devtrack.live's Clarity project. To use your own Clarity project, set `NEXT_PUBLIC_CLARITY_PROJECT_ID`.

### Rotating `ENCRYPTION_KEY`

To rotate `ENCRYPTION_KEY` without breaking existing stored OAuth or integration credentials:

1. Copy the existing `ENCRYPTION_KEY` value into `ENCRYPTION_KEY_PREVIOUS`.
2. Generate and set a new 64-hex-character `ENCRYPTION_KEY` (`openssl rand -hex 32`).
3. Deploy the updated configuration. New credentials are encrypted with `ENCRYPTION_KEY`, while decryption tries `ENCRYPTION_KEY` first and falls back to `ENCRYPTION_KEY_PREVIOUS`.
4. Remove `ENCRYPTION_KEY_PREVIOUS` once all older credentials have been refreshed or are no longer needed. Note that stored WakaTime keys are only re-encrypted when the user saves them again, so keep `ENCRYPTION_KEY_PREVIOUS` until then.

---

## 1. Docker (Recommended)

DevTrack provides a production `Dockerfile` (a Next.js standalone build on `node:22-alpine`) and `docker-compose.production.yml`. The default `docker-compose.yml` runs the development server; see the [Docker development guide](./docker.md).

Production Compose passes only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_APP_URL` as build arguments, because Next.js embeds public configuration when building. Everything else, including the OAuth, service-role, encryption and scheduler secrets, is read at runtime from `.env` through `env_file`; do not put secrets in build arguments. Rebuild the image when public configuration changes.

### Docker Variables Reference Manual

Compose reads these from `.env`:

| Variable                        | Required? | Docker / Self-Hosting Notes                                                                               |
| ------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Yes       | Build argument; the build stops if it is empty.                                                           |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes       | Build argument; the build stops if it is empty.                                                           |
| `NEXT_PUBLIC_APP_URL`           | Optional  | Build argument. Defaults to `http://localhost:3000`; set it to your public URL.                           |
| `SUPABASE_SERVICE_ROLE_KEY`     | Yes       | Server-side Supabase key.                                                                                 |
| `NEXTAUTH_URL`                  | Yes       | Public URL of your deployed Docker instance.                                                              |
| `NEXTAUTH_SECRET`               | Yes       | Secret used by NextAuth for signing sessions.                                                             |
| `GITHUB_ID`                     | Yes       | GitHub OAuth App Client ID.                                                                               |
| `GITHUB_SECRET`                 | Yes       | GitHub OAuth App Client Secret.                                                                           |
| `ENCRYPTION_KEY`                | Yes       | 64 hex chars — used to encrypt stored GitHub tokens.                                                      |
| `CRON_SECRET`                   | Yes       | Bearer secret for scheduled job routes.                                                                   |
| `TRUSTED_PROXY`                 | Yes       | `none` when the container is exposed directly; `cloudflare` only if all traffic comes through Cloudflare. |
| `GITHUB_TOKEN`                  | Optional  | Optional PAT to reduce GitHub API rate-limit issues.                                                      |

`NODE_ENV=production`, `PORT=3000` and `HOSTNAME=0.0.0.0` are set by the compose file, so you don't need them in `.env`.

#### Docker setup steps

1. Clone the repository and navigate into it:
   ```bash
   git clone https://github.com/Priyanshu-byte-coder/devtrack.git
   cd devtrack
   ```
2. Copy the `.env.example` file to `.env` and fill in the required variables.
   ```bash
   cp .env.example .env
   ```
3. Build and start the container:
   ```bash
   docker compose -f docker-compose.production.yml up -d --build
   ```
4. DevTrack will be available at `http://localhost:3000`. The container has a health check that requests `/`.

---

## 2. Railway

Railway is a modern PaaS that can deploy DevTrack directly from a GitHub repository.

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new/template?template=https%3A%2F%2Fgithub.com%2FPriyanshu-byte-coder%2Fdevtrack)

### Manual Setup

1. Click **New Project -> Deploy from GitHub repo** and select your fork of DevTrack.
2. Railway will detect the Node.js environment automatically.
3. Go to the **Variables** tab and add all the required Environment Variables from the table above.
4. Click **Deploy**.
5. Once deployed, go to the **Settings** tab and generate a custom domain to get your `NEXTAUTH_URL`. Don't forget to update your GitHub OAuth app's callback URL to match!

---

## 3. Render

DevTrack includes a `render.yaml` Blueprint for easy deployment on Render's free tier.

1. Create a free account on [Render](https://render.com/).
2. In the Render Dashboard, click **New + -> Blueprint**.
3. Connect your GitHub account and select your fork of DevTrack.
4. Render will automatically detect the `render.yaml` configuration and prompt you to fill in the required environment variables.
   _Note: `NEXTAUTH_SECRET` and `CRON_SECRET` are generated. Supply `ENCRYPTION_KEY` yourself as exactly 64 hex characters (`openssl rand -hex 32`)._
5. Click **Apply**. Render will build and deploy your app.
6. Once live, update your `NEXTAUTH_URL` environment variable to match your Render `.onrender.com` domain, and update your GitHub OAuth settings accordingly.

---

## 4. Netlify

devtrack.live runs on Netlify. `netlify.toml` sets the build (`pnpm build`, Node 22) and Netlify adds its Next.js runtime by itself. Use the **Deploy to Netlify** button in the README, or import your fork in the Netlify dashboard. In the site's environment variables, set the required variables from the table above plus:

| Variable                        | Why                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `TRUSTED_PROXY=netlify`         | Real visitor IPs for rate limiting                                                                |
| `DEPLOY_ENV=production`         | Marks the live site (Netlify's `CONTEXT` only exists at build time). See the analytics note above |
| `PUBLIC_PAGE_CACHE=on`          | Serves signed-out public pages from the CDN                                                       |
| `PUBLIC_PAGE_RENDER_HOST`       | Your `*.netlify.app` host, if pages should render from it rather than your domain                 |
| `NEXT_PUBLIC_HOSTED_ON=netlify` | Shows the "powered by Netlify" footer link (the Open Source plan asks for it)                     |

Netlify drops a response that sends nothing for 30 seconds, which is why batched jobs stop after 20 (see below).

---

## 5. Vercel

Use the **Deploy with Vercel** button in the README. Vercel sets `VERCEL_ENV` and `VERCEL=1`, so you don't need `DEPLOY_ENV`, `TRUSTED_PROXY` or `PUBLIC_PAGE_CACHE`; Vercel Analytics turns on by itself, and so does the Clarity script (see the analytics note above). `vercel.json` turns off automatic deploys from `main`, so either remove that setting in your fork or deploy manually.

---

## 🔧 Troubleshooting

- **Server Error 500 on Login**:
  Make sure your `NEXTAUTH_SECRET` and `ENCRYPTION_KEY` are set. If `ENCRYPTION_KEY` is missing or the wrong length (must be 32 bytes / 64 hex chars), the OAuth callback will crash when attempting to encrypt the GitHub token.
- **Login Redirects back to Home Page infinitely**:
  Ensure your `NEXTAUTH_URL` exactly matches your deployment URL (including `https://` and no trailing slash).
- **Database Fetch Errors**:
  Make sure you ran `supabase/schema.sql` and every later migration in `supabase/migrations/`. Without the `users` and `goals` tables the dashboard fails to load; without the gamification migration the leaderboard, rank badges and seasons fail.
- **Rank badges say "unranked" and nobody moves on the board**:
  The daily gamification job (`/api/cron/gamification`, 00:37 UTC in `.github/workflows/hourly-jobs.yml`) writes the rank snapshots. Make sure your scheduler calls it with `Authorization: Bearer <CRON_SECRET>`.
- **Cron endpoints return 401**:
  Ensure `CRON_SECRET` is set in your environment. Cron routes require a `Authorization: Bearer <CRON_SECRET>` header and fail closed when the secret is absent.
- **AI features not available**:
  AI routes use their corresponding `GROQ_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY`. In production every AI route also needs Upstash Redis, which stores the per-user quotas; without it they return 503. Without a key, AI buttons are hidden or the endpoints return a graceful error. The rest of the app functions normally.
- **Leaderboard rebuild endpoint returns 401**:
  Set `LEADERBOARD_REBUILD_TOKEN` in your environment and pass it in the `x-devtrack-rebuild-token` header when calling `POST /api/leaderboard/rebuild`. The token is only read from that header — passing it as a `?token=` query parameter is not supported, because query strings end up in access and proxy logs.

## Runtime and scheduled jobs

Use Node.js 22.13 or newer within the Node 22 release line, and pnpm 11.13.1 as pinned in package.json. Installs must include pnpm-workspace.yaml and patches/; run `pnpm install --frozen-lockfile`.

Production builds use Webpack so the PWA plugin generates sw.js. Only static assets are cached. Personalized API responses use NetworkOnly and private, no-store headers.

Upgrading an installation whose database predates the October 2026 baseline? Apply the [database adoption guide](../supabase/README.md) first. After deployment, sign in again to store an encrypted primary token for background goal sync.

Scheduled jobs run from `.github/workflows/hourly-jobs.yml`, which calls each route with `Authorization: Bearer <CRON_SECRET>`:

| Route                             | When (UTC)                 |
| --------------------------------- | -------------------------- |
| `/api/cron/goals-sync`            | 00:37, 06:37, 12:37, 18:37 |
| `/api/notifications/weekly`       | 00:37                      |
| `/api/cron/open-source`           | 00:37                      |
| `/api/cron/gamification`          | 00:37                      |
| `/api/sponsors/sync`              | 00:37                      |
| `/api/cron/weekly-digest`         | 09:13 (sends emails)       |
| `/api/notifications/discord-sync` | Every hour at :23          |

To use the workflow on a fork, set the repository secrets `APP_URL` (your site's origin) and `CRON_SECRET`, and change the job's `if: github.repository == 'Priyanshu-byte-coder/devtrack'` line to your repository; otherwise it never runs. Or copy the paths and times into your own scheduler.

Batched jobs (goal sync, weekly webhooks, the weekly digest, open-source sync) work for at most 20 seconds, save a cursor and return `hasMore: true`; call them again until it is false. If the response has `retryAfterSeconds`, wait that long first. That keeps them under Netlify's 30-second edge timeout and any host's function limit. Weekly webhooks skip recipients already delivered to in the last six and a half days. Leases prevent overlapping batches.

Redis coordinates cooldowns between app instances. GitHub quotas remain finite; a rate-limit response includes Retry-After. Clients must wait for that cooldown. Search-based widgets label truncated histories; increasing a token's permissions does not remove GitHub Search's 1,000-result ceiling.
