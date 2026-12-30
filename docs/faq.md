# Frequently Asked Questions

Answers to questions new contributors and self-hosters ask most often. For deeper setup detail, see [DEVELOPMENT.md](../DEVELOPMENT.md) and the [Self-Hosting Guide](./self-hosting.md).

## How do I configure GitHub OAuth?

1. Go to [GitHub → Settings → Developer Settings → OAuth Apps](https://github.com/settings/applications/new) and create a new OAuth App.
2. Set the **Authorization callback URLs** to:
   - Local dev: `http://localhost:3000/api/auth/callback/github`
   - Local dev (secondary GitHub link): `http://localhost:3000/api/auth/link-github/callback`
   - Production: `https://<your-domain>/api/auth/callback/github`
   - Production (secondary GitHub link): `https://<your-domain>/api/auth/link-github/callback`
3. Copy the generated **Client ID** and **Client Secret** into `GITHUB_ID` and `GITHUB_SECRET` in `.env.local`.
4. Make sure `NEXTAUTH_URL` matches the base URL you're running on, and `NEXTAUTH_SECRET` is set (generate one with `openssl rand -base64 32`).

## Why is login not working?

This is almost always one of the following:

- **Callback URL mismatch** — the URL registered on your GitHub OAuth App must exactly match `NEXTAUTH_URL` + `/api/auth/callback/github`, including protocol and trailing slashes.
- **Missing/incorrect `NEXTAUTH_SECRET`** — sessions will silently fail without it.
- **Stale `.env.local`** — restart `pnpm dev` after changing any auth-related env vars; Next.js doesn't hot-reload env files.
- **User row not saved** — sign-in writes the user with the service-role key, so check `SUPABASE_SERVICE_ROLE_KEY` and that `supabase/schema.sql` and every later file in `supabase/migrations/` have been applied in order.
- **Missing or wrong `ENCRYPTION_KEY`** — it must be 64 hex characters (`openssl rand -hex 32`); the OAuth callback fails without it.

If the issue persists, check your browser console and terminal logs for the specific NextAuth error code, then search/open a [Discussion](https://github.com/Priyanshu-byte-coder/devtrack/discussions).

## How do I obtain Supabase credentials?

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **Project Settings → API**.
3. Copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (server-side only — never expose this in client code or commit it)
4. In the Supabase SQL editor, run `supabase/schema.sql`, then each newer file in `supabase/migrations/` one at a time, in filename order, before starting the app. See the [database guide](../supabase/README.md).

## Why are GitHub metrics not loading?

- You may be hitting a **GitHub rate limit**. Dashboard widgets use your own OAuth token; badges, the leaderboard and scheduled jobs use the optional server `GITHUB_TOKEN` (a personal access token) in `.env.local`. Wait for the cooldown, or set `GITHUB_TOKEN` to raise the server-side limit. A placeholder value left from `.env.example` makes those requests fail, so delete it if you don't have a token.
- Check that your GitHub OAuth scopes were granted during sign-in — if you denied a permission, re-authenticate by signing out and back in.
- If you're self-hosting behind a proxy or firewall, confirm outbound requests to `api.github.com` aren't being blocked.
- Look at the server logs/terminal for the specific API error (403 usually means rate-limited; 401 means a token problem).

## Am I on the leaderboard automatically?

Yes, if your account was created after November 3, 2026: new players start with a public profile and a spot on the public leaderboard, and the dashboard shows a one-time banner with a **Hide me** button. Accounts created earlier keep whatever they chose. You can switch either setting any time in **Settings → Profile** and **Settings → Leaderboard**. The board shows totals only (score, tier, streak, contribution counts); private repository names and code are never shown.

## I turned the leaderboard on but don't see myself

The board is rebuilt by a scheduled job a few times a day, so a new entry shows up within a few hours. Leaving the board takes effect at once. The rank on your README badge and share card comes from the daily snapshot, so it can lag the live board by up to a day.

## How is the score calculated?

See the [score guide](https://devtrack.live/guides/devtrack-score): a 0–1000 blend of consistency (30%), impact (30%), volume (25%) and breadth (15%), plus six tiers and XP-based levels.

## How do I add DevTrack badges to my README?

See [BADGE_API.md](../BADGE_API.md) or the [README stats guide](https://devtrack.live/guides/github-stats-readme).

## How do I run tests?

```bash
# Unit tests
pnpm test

# End-to-end tests (Playwright, first-time setup)
npx playwright install --with-deps chromium
pnpm run test:e2e

# Run a single e2e spec
npx playwright test e2e/goals.spec.ts

# Visual regression tests
npx playwright test -c playwright.visual.config.mjs
```

E2E tests use mocked external calls (no real GitHub/Supabase credentials needed) and also run automatically on every PR via `.github/workflows/e2e.yml`.

## How can I contribute?

1. Browse [open issues](https://github.com/Priyanshu-byte-coder/devtrack/issues) and start with one labeled `good first issue`.
2. Comment `/assign` on the issue to get assigned before starting work.
3. Fork the repo, branch off `main` (e.g. `feat/issue-42-description`), and open a PR.
4. Before pushing, make sure CI passes locally:
   ```bash
   pnpm run lint && pnpm run type-check
   ```
5. See [CONTRIBUTING.md](../CONTRIBUTING.md) for commit message style, branch naming conventions, and the review process.

Questions are welcome anytime in [Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions).

## Which Node.js and pnpm versions are supported?

| Tool    | Version       | Check           |
| ------- | ------------- | --------------- |
| Node.js | 22.13+ (22.x) | `node -v`       |
| pnpm    | 11.13.1       | `pnpm -v`       |
| Git     | any           | `git --version` |

Both come from `package.json` (`engines` and `packageManager`). Let Corepack provide the pinned pnpm:

```bash
corepack enable
corepack prepare pnpm@11.13.1 --activate
```

If you hit install or build errors, aligning your Node.js and pnpm versions with the table above is the first thing to check.

## Testing reference

DevTrack ships a Playwright end-to-end suite in `e2e/` covering the landing page, sign-in and auth redirects, the dashboard, goals, streaks, the leaderboard, duels, player cards, settings, themes and API auth checks. No real credentials are needed: external calls are mocked with `page.route()`.

The test server is configured in `playwright.config.mjs`. It starts `next dev` on `http://127.0.0.1:3002` with placeholder credentials, so no `.env.local` is required.

Visual regression tests live in `tests/visual/`, with baselines in `tests/snapshots/`. They run in CI (`.github/workflows/visual-regression.yml`) on PRs that touch `src/app` or `src/components`. Use the same Linux/Chromium environment as CI to avoid OS-specific rendering differences. The suite uses a `1280x720` viewport and fails when more than 15% of pixels differ (`maxDiffPixelRatio: 0.15`):

```bash
# Run visual regression tests
npx playwright test -c playwright.visual.config.mjs

# Update baselines
npx playwright test -c playwright.visual.config.mjs --update-snapshots
```
