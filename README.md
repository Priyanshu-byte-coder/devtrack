<div align="center">

<img src="./.github/assets/readme/bit.svg" alt="Bit, DevTrack's pixel mascot" width="72" />

# ▲ DevTrack

**Turn your GitHub into a high score.**

Your commits, PRs, reviews and streaks become one score, one tier and one spot on a global leaderboard.<br />
Look anyone up, duel your friends, flex it in your README. Free and open source.

<br />

[![Play](https://img.shields.io/badge/▶_play-devtrack.live-6ba8ff?style=for-the-badge&labelColor=0b1024)](https://devtrack.live)

[![CI](https://github.com/Priyanshu-byte-coder/devtrack/actions/workflows/ci.yml/badge.svg)](https://github.com/Priyanshu-byte-coder/devtrack/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Stars](https://img.shields.io/github/stars/Priyanshu-byte-coder/devtrack?style=flat&color=yellow)](https://github.com/Priyanshu-byte-coder/devtrack/stargazers)
[![Contributors](https://img.shields.io/github/contributors/Priyanshu-byte-coder/devtrack?color=brightgreen)](https://github.com/Priyanshu-byte-coder/devtrack/graphs/contributors)
[![Discord](https://img.shields.io/badge/discord-join-5865F2?logo=discord&logoColor=white)](https://discord.gg/zpWbS2Aajs)
[![WhatsApp](https://img.shields.io/badge/whatsapp-join-25D366?logo=whatsapp&logoColor=white)](https://chat.whatsapp.com/GhFkhp12iPyL80XST2jwZs)

<br />

<a href="https://youtube.com/shorts/RuArlADjlmQ"><img src="./.github/assets/readme/trailer.png" alt="Watch the 41-second DevTrack trailer: look up a score, climb the leaderboard, duel a friend, flex your README badges" width="90%" /></a>

<sub>▶ <a href="https://youtube.com/shorts/RuArlADjlmQ">Watch the trailer</a> (0:41) or type any GitHub username at <a href="https://devtrack.live">devtrack.live</a>. No sign-up needed.</sub>

<br /><br />

[**Play**](#play) · [**Contribute**](#contribute) · [**Run your own**](#run-your-own) · [**Sponsor**](#sponsor)

</div>

---

## Play

1. **[Sign in with GitHub](https://devtrack.live/auth/signin).** You approve on github.com; DevTrack never sees your password.
2. **Get your player card:** a 0–1000 score, a tier from Bronze to Legend, XP, levels and a global rank, built from your real activity.
3. **Flex it:** duel friends, share your card and add live badges to your README.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./.github/assets/readme/leaderboard.png" alt="DevTrack leaderboard: a 3D pyramid of players with the top three at its peak, and a season countdown" width="100%" />
      <br /><sub><b>Leaderboard</b>: overall, streak, commits and PRs, by language, per week, month or all time</sub>
    </td>
    <td width="50%" align="center">
      <img src="./.github/assets/readme/duel.png" alt="A DevTrack duel between torvalds and gaearon, won 5 to 2" width="100%" />
      <br /><sub><b>Duels</b>: any two GitHub users, eight rounds, one shareable result</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./.github/assets/readme/player-card.png" alt="A DevTrack player page with tier, level, XP, global rank, score and streak beside a giant 3D coin" width="100%" />
      <br /><sub><b>Player cards</b>: rank, tier, level, XP and score history</sub>
    </td>
    <td width="50%" align="center">
      <img src="./.github/assets/readme/dashboard-hq.png" alt="The DevTrack dashboard: the current streak, this week's commits, merged PRs and active days, and Bit playing a 3D arcade machine" width="100%" />
      <br /><sub><b>Dashboard</b>: your week on an arcade machine, plus PR, review, streak and repo analytics</sub>
    </td>
  </tr>
</table>

**Also inside:** Year in Code recaps, top developers by language and country, goals as quests, AI resume and coding personality, four themes, and English, Spanish, Hindi and Portuguese (Brazil).

### README badges

<p align="center">
  <a href="https://devtrack.live/u/priyanshu-byte-coder"><img src="https://devtrack.live/api/badge/rank?user=priyanshu-byte-coder" alt="DevTrack rank" height="80" /></a>
  <a href="https://devtrack.live/u/priyanshu-byte-coder"><img src="https://devtrack.live/api/badge/streak-shield?user=priyanshu-byte-coder" alt="DevTrack streak" height="80" /></a>
  <a href="https://devtrack.live/u/priyanshu-byte-coder"><img src="https://devtrack.live/api/badge/commits?user=priyanshu-byte-coder" alt="DevTrack commits this month" height="80" /></a>
</p>

Sign in once, then paste this into your profile README (replace `YOUR_LOGIN`):

```md
[![DevTrack rank](https://devtrack.live/api/badge/rank?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
[![Coding streak](https://devtrack.live/api/badge/streak-shield?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
[![Commits this month](https://devtrack.live/api/badge/commits?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
```

**Hall of Fame card:** your tier, six trophy tracks and the 1,000+ star projects you've had pull requests merged into, in one card. Add `&style=classic` for a plain version in light or dark.

<p align="center">
  <a href="https://devtrack.live/u/priyanshu-byte-coder"><img src="https://devtrack.live/api/badge/hall-of-fame?user=priyanshu-byte-coder" alt="DevTrack Hall of Fame card" width="80%" /></a>
</p>

```md
[![DevTrack Hall of Fame](https://devtrack.live/api/badge/hall-of-fame?user=YOUR_LOGIN)](https://devtrack.live/u/YOUR_LOGIN)
```

More options in [BADGE_API.md](./BADGE_API.md).

**Your data, your call.** You can hide your profile or leave the leaderboard in one click. The board shows totals only, never private repository names or code. Export or delete your account any time.

---

## Contribute

**450+ contributors · 1,500+ merged PRs · 700+ forks.** Maintainers review every PR and mentor newcomers.

Try it in two minutes, no accounts or API keys needed. With Node.js 22.13+ and pnpm 11 (via Corepack), demo mode runs the public pages on sample data:

```bash
git clone https://github.com/Priyanshu-byte-coder/devtrack.git
cd devtrack
pnpm install
pnpm dev:demo   # http://localhost:3000, then try /leaderboard and /u/playwright-user
```

Good first changes:

| Area           | Where                               | Example                                   |
| -------------- | ----------------------------------- | ----------------------------------------- |
| Bit's dialogue | `src/lib/buddy-lines.ts`            | Funnier tips or leaderboard trash talk    |
| Translations   | `messages/*.json`                   | Add a language or fill in missing strings |
| Guides         | `src/content/guides.tsx`            | Answer a question developers search for   |
| Pixel art      | `src/components/pixel/PixelArt.tsx` | Draw a new 8×8 icon                       |
| Tests          | `test/`, `e2e/`                     | Cover an untested helper or page          |

**How it works:** pick an [open issue](https://github.com/Priyanshu-byte-coder/devtrack/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and comment to get assigned, branch from `main`, run `pnpm run lint && pnpm run type-check && pnpm test`, then open a PR. [CONTRIBUTING.md](./CONTRIBUTING.md) covers code style, the arcade design system and reviews, and [DEVELOPMENT.md](./DEVELOPMENT.md) the full signed-in setup.

> **Winter of Code Social 2026:** DevTrack is a [WOCS](https://woc.codesocial.tech) project. Register only if you want to earn WOCS points. You can contribute without registering. See [how WOCS points and labels work](./CONTRIBUTING.md#winter-of-code-social-wocs-2026).

### Tech stack

| Layer      | Technology                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend   | Next.js 16 (App Router), React, TypeScript, Tailwind CSS, Motion                                                                                    |
| Data       | Supabase (PostgreSQL, Row Level Security), GitHub GraphQL and REST APIs                                                                             |
| Staging    | [Neon](https://neon.tech) branches for rehearsing migrations ([guide](./docs/self-hosting.md#recommended-rehearse-schema-changes-on-a-neon-branch)) |
| Auth       | GitHub OAuth via NextAuth.js                                                                                                                        |
| AI         | Anthropic Claude and Groq                                                                                                                           |
| i18n       | next-intl                                                                                                                                           |
| Testing    | Vitest, Playwright                                                                                                                                  |
| Monitoring | Sentry                                                                                                                                              |
| Hosting    | Netlify, with scheduled jobs on GitHub Actions                                                                                                      |

<details>
<summary><b>Documentation</b></summary>

| Guide                                        | What it covers                                        |
| -------------------------------------------- | ----------------------------------------------------- |
| [DEVELOPMENT.md](./DEVELOPMENT.md)           | Local setup, environment variables, project structure |
| [CONTRIBUTING.md](./CONTRIBUTING.md)         | Workflow, code style, the arcade design system        |
| [Architecture](./ARCHITECTURE.md)            | How the app, data and gamification fit together       |
| [Self-hosting guide](./docs/self-hosting.md) | Deploying your own production instance                |
| [Database guide](./supabase/README.md)       | Schema, migrations and upgrading an existing install  |
| [API reference](./docs/api.md)               | REST API; interactive Swagger UI at `/api-docs`       |
| [FAQ](./docs/faq.md)                         | Sign-in, the leaderboard, badges, testing             |

</details>

---

## Run your own

You'll need a free [Supabase](https://supabase.com) project and a [GitHub OAuth App](https://github.com/settings/applications/new).

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/Priyanshu-byte-coder/devtrack) [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FPriyanshu-byte-coder%2Fdevtrack&project-name=devtrack&repository-name=devtrack&env=NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,NEXTAUTH_URL,NEXTAUTH_SECRET,GITHUB_ID,GITHUB_SECRET,ENCRYPTION_KEY&envDescription=Supabase%20keys%2C%20GitHub%20OAuth%20app%20credentials%2C%20and%20a%20NextAuth%20secret&envLink=https%3A%2F%2Fgithub.com%2FPriyanshu-byte-coder%2Fdevtrack%2Fblob%2Fmain%2FDEVELOPMENT.md)

Or run it locally with `cp .env.example .env.local` and `pnpm dev`, then follow the [self-hosting guide](./docs/self-hosting.md) (including key rotation via `ENCRYPTION_KEY_PREVIOUS`) or the [Docker guide](./docs/docker.md). Upgrading an existing install? Follow the [database adoption guide](./supabase/README.md) first.

---

## Sponsor

DevTrack is where developers come back to check their rank, and its repository brings in new open-source contributors every day. Sponsors get one clearly labelled slot on the leaderboard (no tracking scripts), their logo here, and a thank-you on the [sponsor page](https://devtrack.live/sponsor). Funding pays for hosting, AI costs and maintainer time.

<div align="center">

[**Become a sponsor**](https://devtrack.live/sponsor) · [GitHub Sponsors](https://github.com/sponsors/Priyanshu-byte-coder) · [Buy Me a Chai](https://www.buymeachai.in/devtrack)

</div>

Not ready to sponsor? A [star](https://github.com/Priyanshu-byte-coder/devtrack/stargazers) helps other developers find DevTrack.

## Supported by

<p align="center">
  <a href="https://www.netlify.com"><img src="https://www.netlify.com/assets/badges/netlify-badge-color-accent.svg" alt="Deploys by Netlify" height="51" /></a>
  &nbsp;&nbsp;
  <a href="https://sentry.io">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://sentry-brand.storage.googleapis.com/sentry-logo-white.png" />
      <img src="https://sentry-brand.storage.googleapis.com/sentry-wordmark-dark-280x84.png" alt="Sentry" height="44" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.netlify.com">Netlify</a> hosts devtrack.live through its <a href="https://www.netlify.com/legal/open-source-policy/">Open Source plan</a>, and <a href="https://sentry.io">Sentry</a> provides error monitoring through its open-source sponsorship.
</p>

---

## Community

[WhatsApp community](https://chat.whatsapp.com/GhFkhp12iPyL80XST2jwZs) · [Discord](https://discord.gg/zpWbS2Aajs) · [Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions) · [Issues](https://github.com/Priyanshu-byte-coder/devtrack/issues/new/choose) · [contact@devtrack.live](mailto:contact@devtrack.live)

Please follow the [Code of Conduct](./CODE_OF_CONDUCT.md). Found a security issue? See [SECURITY.md](./SECURITY.md).

**Maintainers:** [Priyanshu Doshi](https://github.com/Priyanshu-byte-coder) (founder), [Saahil Doshi](https://github.com/Legit-Ox), [Kuldeep](https://github.com/Kuldeeep18), [Neev Modh](https://github.com/neevmodh)

<div align="center">

<a href="https://github.com/Priyanshu-byte-coder/devtrack/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Priyanshu-byte-coder/devtrack" alt="DevTrack contributors" />
</a>

<sub>Every one of these people shipped something to DevTrack. Want your avatar here? Pick a <a href="https://github.com/Priyanshu-byte-coder/devtrack/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22">good first issue</a>.</sub>

</div>

---

<sub>MIT licensed, see [LICENSE](./LICENSE). The hosted service at devtrack.live has its own [Terms](https://devtrack.live/terms) and [Privacy Policy](https://devtrack.live/privacy-policy). DevTrack is not affiliated with GitHub, Inc.</sub>
