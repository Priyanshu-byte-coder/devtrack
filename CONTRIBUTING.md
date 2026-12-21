# Contributing to DevTrack

Thanks for your interest in DevTrack. First contribution or hundredth, you are welcome here.

This project has a [Code of Conduct](./CODE_OF_CONDUCT.md). By taking part, you agree to follow it.

## Table of Contents

- [Quick start](#quick-start)
- [Prerequisites](#prerequisites)
- [Local development setup](#local-development-setup)
  - [Configure environment variables](./DEVELOPMENT.md#4-configure-environment)
  - [Verify dashboard setup](./DEVELOPMENT.md#5-run-the-dev-server)
- [Before you push](#before-you-push)
- [Code Style & Standards](#code-style--standards)
- [Branch Naming Conventions](#branch-naming-conventions)
- [Commit Guidelines](#commit-guidelines)
- [Issue Labels & Difficulty Levels](#issue-labels--difficulty-levels)
- [Winter of Code Social (WOCS) 2026](#winter-of-code-social-wocs-2026)
- [Pull Request (PR) Checklist](#pull-request-pr-checklist)
- [Self-Hosting & Deployment](#self-hosting--deployment)
- [Frequently Asked Questions (FAQ)](#frequently-asked-questions-faq)

---

## Quick start

1. Find an open issue and comment `/assign` (or "assign me") to get assigned. See [Guidelines](#guidelines).
2. Fork the repository, then clone your fork and add the upstream remote:

   ```bash
   git clone https://github.com/<your-username>/devtrack.git
   cd devtrack
   git remote add upstream https://github.com/Priyanshu-byte-coder/devtrack.git
   ```

3. Activate the pinned pnpm version and install dependencies:

   ```bash
   corepack enable
   corepack prepare pnpm@11.13.1 --activate
   pnpm install
   ```

4. Start the app:

   ```bash
   pnpm dev:demo
   ```

   Demo mode runs the landing page, leaderboard, player cards, duels, top developers and guides on built-in sample data at http://localhost:3000. No Supabase project, GitHub OAuth app or API keys needed.

5. Working on the signed-in dashboard? Follow [DEVELOPMENT.md](./DEVELOPMENT.md) to set up Supabase, a GitHub OAuth app and `.env.local`, then run `pnpm dev`.

6. Create a branch, make your change, run the [checks](#before-you-push), and open a PR against `main`.

---

## Prerequisites

| Tool    | Version                   |
| ------- | ------------------------- |
| Node.js | 22.13 or newer, 22.x only |
| pnpm    | 11.13.1 via Corepack      |
| Git     | any recent version        |

Use pnpm only. CI runs `pnpm install --frozen-lockfile` against `pnpm-lock.yaml`.

For the signed-in dashboard you also need:

- A free [Supabase](https://supabase.com) project.
- A GitHub OAuth app with homepage URL `http://localhost:3000` and callback URL `http://localhost:3000/api/auth/callback/github`.

[DEVELOPMENT.md](./DEVELOPMENT.md) walks through both.

---

## Local development setup

[DEVELOPMENT.md](./DEVELOPMENT.md) is the full guide: Supabase and database schema, the GitHub OAuth app, environment variables, project structure, available scripts and common errors. [.env.example](./.env.example) documents every environment variable.

For the signed-in dashboard, [configure `.env.local`](./DEVELOPMENT.md#4-configure-environment) after setting up Supabase and GitHub OAuth. Then [validate the configuration and test sign-in](./DEVELOPMENT.md#5-run-the-dev-server). Demo mode skips both steps.

Useful links:

- [docs/architecture.md](./docs/architecture.md): how pages, API routes and Supabase fit together.
- [docs/HUSKY_TROUBLESHOOTING.md](./docs/HUSKY_TROUBLESHOOTING.md): fixing the pre-commit hook.

---

## Before you push

Run these local pnpm checks before pushing. See the [CI workflow](./.github/workflows/ci.yml) for the full set of checks:

```bash
pnpm run lint
pnpm run type-check
pnpm test
```

Depending on what you changed, also run:

| You changed                          | Run                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| An API route under `src/app/api`     | `pnpm api:generate` to update `public/openapi.yaml` (CI checks it with `pnpm api:check`)                                      |
| A migration in `supabase/migrations` | Leave `supabase/schema.sql` unchanged and follow the [schema synchronization guide](./DEVELOPMENT.md#schema-synchronization-important) to document the migration, run `pnpm test:db`, and regenerate types. |
| Build config, dependencies or env    | `pnpm build`                                                                                                                  |
| A user flow covered by e2e tests     | `pnpm test:e2e`                                                                                                               |

A Husky pre-commit hook runs `lint-staged`: ESLint with `--fix` and Prettier on the files you staged. If it fails, see [docs/HUSKY_TROUBLESHOOTING.md](./docs/HUSKY_TROUBLESHOOTING.md).

---

## Code Style & Standards

### Linting, formatting and types

- ESLint (`pnpm run lint`) and Prettier (settings in `.prettierrc`). The pre-commit hook formats staged files for you.
- TypeScript in strict mode (`pnpm run type-check`). Avoid `any`.

### Clean code

- Remove unused imports and variables.
- Remove debugging statements such as `console.log` and temporary comments.
- Use semantic HTML and keep pages usable with a keyboard and a screen reader.

### Translations

DevTrack ships in English, Spanish, Hindi and Brazilian Portuguese (`messages/en.json`, `es.json`, `hi.json`, `pt-BR.json`). Add new UI strings to `messages/en.json`. Missing keys in other locales fall back to English, so translations can follow in a separate PR.

### UI: the arcade design system

DevTrack has a pixel/arcade look and four themes (arcade, daylight, terminal, synthwave). New UI should use the shared pieces instead of one-off styles:

| Use                                               | For                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| `.px-frame` (`--px-c` sets the colour)            | Cards and panels: square, notched pixel border                          |
| `.px-btn`, `.px-btn-sm`, `.px-btn-ghost`          | Buttons and button-styled links                                         |
| `font-pixel`                                      | Headings, HUD labels, numbers and tabs. **Never** for body text         |
| `.stat-cell` + `--stat-c`, `.stat-value`          | Stat tiles with a colour key and a pixel number                         |
| `arcadeTabClass()` from `components/ui/arcade.ts` | Tab and toggle groups                                                   |
| `PixelArt`, `PixelSprite`                         | Pixel icons and Bit the mascot (`components/pixel`, `components/buddy`) |
| `PageHeader`, `SectionTitle`                      | Dashboard page titles and section labels (`components/shell`)           |

A few rules keep it consistent:

- Square corners: avoid `rounded-*` on cards, tiles and buttons.
- Use theme variables (`var(--card)`, `var(--foreground)`, `var(--accent)`...) instead of fixed colours, so every theme works.
- Animation uses `steps()` for a pixel feel, and every animation needs a `prefers-reduced-motion` fallback in `globals.css`.
- Each chart or stat should appear once: check whether a page already shows it before adding a widget.

---

## Branch Naming Conventions

Create a branch for each issue in your fork. Never commit to `main`.

Format: `prefix/short-descriptive-name`

| Prefix      | Example                          |
| ----------- | -------------------------------- |
| `feat/`     | `feat/add-achievements-tab`      |
| `fix/`      | `fix/oauth-token-expiry`         |
| `docs/`     | `docs/update-installation-guide` |
| `test/`     | `test/visual-regression-setup`   |
| `refactor/` | `refactor/api-routes`            |
| `chore/`    | `chore/update-dependencies`      |

---

## Commit Guidelines

Use [Conventional Commits](https://www.conventionalcommits.org):

```text
type(scope): short, imperative description
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`.

```text
feat(auth): add GitHub OAuth login
fix(dashboard): resolve chart container scaling on mobile
docs(contributing): document environment variables
```

PRs are squash-merged, so your **PR title** becomes the commit on `main`. Give it the same format.

---

<a name="7-issue-labels--difficulty-levels"></a>

## Issue Labels & Difficulty Levels

Issues carry a `level:*` label so you can gauge scope before picking one up:

| Label                | Difficulty   | Typical scope                                            |
| -------------------- | ------------ | -------------------------------------------------------- |
| `level:beginner`     | Beginner     | Simple styling, documentation fixes, minor bugs          |
| `level:intermediate` | Intermediate | Feature additions, routing changes, basic tests          |
| `level:advanced`     | Advanced     | Complex logic, API integrations, deep layout refactoring |
| `level:critical`     | Critical     | Security fixes, data-integrity issues                    |

New here? Start with a [`good first issue`](https://github.com/Priyanshu-byte-coder/devtrack/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or a `level:beginner` issue.

### Guidelines

- **Get assigned first.** Comment `/assign`, "assign me" or "I'd like to work on this" on an open, unassigned issue. The bot assigns you and adds `status:assigned`. Don't open a PR for an issue assigned to someone else.
- **Up to 5 open issues at a time.** The bot won't assign more. Release one you can't finish by commenting `/unassign` on it. One or two at a time keeps reviews focused.
- **7-day auto-unassign.** If you don't open a PR within 7 days of assignment, the bot unassigns you so others can pick it up. Still working on it? Comment on the issue and ask to be re-assigned.
- **Link the issue** in your PR description (`Closes #45`).
- **Low-effort PRs** (whitespace-only changes, bulk PRs made to collect points) are closed without merging and may be labelled `invalid`. They don't count toward programs such as WOCS.

### AI policy

AI tools are allowed, for code, tests and docs alike. PRs are reviewed the same way whoever or whatever wrote them: they need to work, pass CI, fit the issue and follow the guidelines here, and you should be able to answer review questions about your change.

---

## Winter of Code Social (WOCS) 2026

DevTrack is taking part in [Winter of Code Social](https://woc.codesocial.tech), a free open-source program by Code Social. PRs merged between **1 November 2026 and 31 January 2027** can earn WOCS points.

### Getting points

1. **Register** at [woc.codesocial.tech](https://woc.codesocial.tech/get-involved) with the GitHub account you'll open PRs from. Unregistered accounts get no points, even for merged PRs.
2. **Get assigned before you start.** Comment `/assign` (or "assign me") on an open issue with a line about your approach; the bot assigns you if nobody else has it.
3. **Open a PR** that links the issue (`Closes #123`) and passes CI, and **tick the Winter of Code Social box** at the bottom of the PR template. That box is how we know your PR is part of WOCS; PRs without it are treated as regular contributions. Follow the usual [PR checklist](#pull-request-pr-checklist).
4. **The labels are handled for you.** Once the box is ticked, a bot adds `wocs` and the level of the issue your PR closes, and posts one comment on how points work. A `wocs-labels` status check stays red until the PR has `wocs` and exactly one level label. A maintainer confirms the level (`level 1`, `level 2` or `level 3`) before merging. Once a PR is merged its level is final.

| WOCS label | Points | Usually matches                    | Typical scope                                 |
| ---------- | ------ | ---------------------------------- | --------------------------------------------- |
| `level 1`  | 2      | `level:beginner`                   | Docs, translations, small fixes, first issues |
| `level 2`  | 5      | `level:intermediate`               | Bug fixes, tests, small features              |
| `level 3`  | 11     | `level:advanced`, `level:critical` | Larger features, refactors, architecture      |

Maintainers and WOCS mentors set the level from the work actually done, so a PR can land at a different level than its issue.

### Ground rules

- Work on one or two issues at a time (5 at most) and release any you can't finish with `/unassign`. The [7-day auto-unassign](#guidelines) still applies.
- One branch per issue, never commit to `main`, and keep each PR to its issue.
- Only merged PRs count. Filler or point-farming PRs are closed without review.
- Questions about points or the program: the [Code Social Discord](https://discord.gg/MSTNyRSPYW) (`#wocs-help`) or `codesocialcommunity@gmail.com`. Questions about DevTrack itself: the issue, the [DevTrack Discord](https://discord.gg/zpWbS2Aajs), or [Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions).

---

## Pull Request (PR) Checklist

The [PR template](./.github/pull_request_template.md) asks for these. Before you open a PR:

- You were assigned to the linked issue, and the PR body says `Closes #<issue-number>`.
- `pnpm run lint`, `pnpm run type-check` and `pnpm test` pass locally, plus any extra checks from [Before you push](#before-you-push).
- Tests are added or updated where it makes sense.
- UI changes follow the [arcade design system](#ui-the-arcade-design-system), work on mobile and with the keyboard, and include before and after screenshots (desktop and mobile).
- The description says what changed, why, and how a reviewer can test it.
- Only `pnpm-lock.yaml` changes for dependencies. Never commit `package-lock.json`.
- The PR stays on its issue. Unrelated fixes go in their own PR.
- You can explain every line of the change ([AI policy](#ai-policy)).

---

## Self-Hosting & Deployment

To run your own DevTrack instance, see [docs/self-hosting.md](./docs/self-hosting.md) and [docs/docker.md](./docs/docker.md).

---

## Frequently Asked Questions (FAQ)

If your question isn't covered here, ask in [GitHub Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions) or the [DevTrack Discord](https://discord.gg/zpWbS2Aajs).

<details>
<summary><strong>Do I need accounts and API keys to contribute?</strong></summary>

Not for the public pages. `pnpm dev:demo` runs them on sample data with no setup. You need Supabase, a GitHub OAuth app and the required variables in `.env.local` only to sign in and work on the dashboard. Optional keys (AI providers, Upstash Redis, `GITHUB_TOKEN`) turn on extra features. [DEVELOPMENT.md](./DEVELOPMENT.md) and [.env.example](./.env.example) list them all.

</details>

<details>
<summary><strong>Which branch should my PR target?</strong></summary>

`main` on `Priyanshu-byte-coder/devtrack`. Work on a feature branch in your fork.

</details>

<details>
<summary><strong>How do I keep my fork up to date?</strong></summary>

```bash
git fetch upstream
git checkout main
git rebase upstream/main
git push origin main
```

Before opening or updating a PR, rebase your feature branch onto the latest `upstream/main`.

</details>

<details>
<summary><strong>My PR has merge conflicts. How do I fix them?</strong></summary>

```bash
git fetch upstream
git rebase upstream/main
# resolve conflicts in your editor, then:
git add <resolved files>
git rebase --continue
git push --force-with-lease origin your-branch-name
```

If you're unsure how to resolve a conflict, ask in your PR before force-pushing.

</details>

<details>
<summary><strong>GitHub sign-in doesn't work locally. What should I check?</strong></summary>

- The OAuth app callback URL is exactly `http://localhost:3000/api/auth/callback/github`.
- `NEXTAUTH_URL` is `http://localhost:3000`, with no trailing slash.
- `GITHUB_ID` and `GITHUB_SECRET` match your OAuth app, and `ENCRYPTION_KEY` is set (64 hex characters, `openssl rand -hex 32`).
- You restarted the dev server after editing `.env.local`.

More fixes are in the common errors section of [DEVELOPMENT.md](./DEVELOPMENT.md).

</details>

<details>
<summary><strong>What happens after I open a PR?</strong></summary>

A bot adds `type:*` labels from your title and changed files, and CI runs type-check, lint, tests, build and a few audits. A maintainer reviews it and may ask for changes. When it's approved, it is squash-merged into `main`.

</details>

<details>
<summary><strong>Where can I ask for help?</strong></summary>

- Comment on your assigned issue or PR.
- [GitHub Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions) or the [DevTrack Discord](https://discord.gg/zpWbS2Aajs).
- [Open an issue](https://github.com/Priyanshu-byte-coder/devtrack/issues/new/choose) for bugs or unclear docs.

</details>
