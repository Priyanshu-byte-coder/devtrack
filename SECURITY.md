# Security Policy

## Supported Versions

| Version                       | Supported |
| ----------------------------- | --------- |
| `main` branch / devtrack.live | Yes       |
| Older commits and tags        | No        |

Fixes land on `main` and are deployed to devtrack.live. If you self-host, update to the latest `main` to get them.

---

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Use GitHub's private disclosure system:
👉 **[Report a vulnerability](https://github.com/Priyanshu-byte-coder/devtrack/security/advisories/new)**

This creates an encrypted private thread between you and the maintainer. Your report is never visible to the public until a fix is released.

If the advisory page is unavailable, email **security@devtrack.live** as a fallback.

### What to Include in Your Report

When reporting a vulnerability, please include:

- A clear description of the issue
- Steps to reproduce the vulnerability
- Potential impact
- Screenshots, logs, or proof-of-concept code (if applicable)
- Suggested remediation (optional but appreciated)

---

## Expected Response Time & Escalation

| Severity | Fix Timeline        |
| -------- | ------------------- |
| Critical | Within **72 hours** |
| High     | Within **7 days**   |
| Medium   | Within **14 days**  |

**Acknowledgement** is within 48 hours for all reports. Fix timeline is communicated within 5 business days.

### Escalation Paths

- **No response in 48h** — Tag `@Priyanshu-byte-coder` on the advisory thread
- **No response in 72h** — Email **security@devtrack.live** with the advisory reference
- **Disagreement on severity** — Request re-assessment with supporting evidence in the advisory thread

---

## What Happens After a Report Is Received

1. **Initial Report** — Open a [Security Advisory](https://github.com/Priyanshu-byte-coder/devtrack/security/advisories/new)
2. **Acknowledgement** — Maintainers respond within 48 hours
3. **Assessment** — Issue is triaged as Critical, High, Medium, or Low severity
4. **Fix** — A patch is developed, tested, and released per the timeline above
5. **Disclosure** — Coordinated public disclosure after the fix is deployed via [GitHub Security Advisories](https://github.com/Priyanshu-byte-coder/devtrack/security/advisories)

Reporters are credited by name unless they request anonymity.

---

## Scope

### In Scope

- Authentication bypass or session vulnerabilities
- GitHub OAuth token leakage or revocation gaps
- Cross-user data exposure via caching or shared tokens
- SQL injection or Supabase data exposure
- Server-side request forgery (SSRF) via GitHub API proxy
- Missing security headers enabling clickjacking or content injection
- Rate limit exhaustion on shared server tokens

### Out of Scope

- Issues requiring physical device access
- Social engineering
- Volumetric DoS on free-tier Netlify/Supabase infrastructure

---

## Recognition

Security fixes are labeled **`level:critical`** — the highest difficulty tier (see [CONTRIBUTING.md](./CONTRIBUTING.md#issue-labels--difficulty-levels)). A private advisory serves as the issue record; no public issue is required.

### Contributor Responsibilities

- Report security issues privately via Security Advisories (never public issues)
- Include reproduction steps and impact assessment
- Allow maintainers reasonable time to fix before public disclosure
- Follow responsible disclosure practices

---

## Row Level Security (RLS)

DevTrack signs users in with NextAuth, which does not issue Supabase user JWTs, so RLS policies based on `auth.uid()` would not apply. Instead:

- Every application table has RLS enabled, and all table grants are revoked from the browser roles `anon` and `authenticated`. The anon key cannot read or write any table.
- Server routes check the NextAuth session and enforce ownership (and room membership) before querying with the service-role client (`supabaseAdmin`).
- The service-role key is server-side only and never exposed to clients.
- Every migration must keep this true for new tables; `pnpm test:db` checks RLS and grants on every table. See the [database guide](./supabase/README.md).

---

## API Logging Redaction Standards

This section is the reference for **what may and may not appear in logs** produced by DevTrack's API routes and scheduled jobs. Server code logs with `console.*`; there is no central logger. When a Sentry DSN is set, `console.warn` and `console.error` output is also sent to Sentry (`consoleLoggingIntegration` in `sentry.server.config.ts`), so anything logged at those levels leaves the server.

### What Must NEVER Be Logged

The following are strictly forbidden in any log line at any level (including debug):

| Category                              | Examples                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Authentication tokens**             | GitHub OAuth tokens, Supabase service-role keys, JWT bearer tokens, session cookies, refresh tokens, API keys            |
| **Secrets**                           | `GITHUB_SECRET`, `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, webhook secrets, Jira credentials |
| **PII**                               | Email addresses, full names from contact forms, IP addresses tied to a user                                              |
| **Request/response bodies in full**   | Contact form messages, webhook payloads, AI prompts that include user data                                               |
| **Cookies and Authorization headers** | `Cookie:`, `Authorization:`, `Set-Cookie:` values                                                                        |

### Log Levels

| Level   | Use for                                | Examples                                                       |
| ------- | -------------------------------------- | -------------------------------------------------------------- |
| `error` | Failures requiring attention           | `Failed to sync repo data`, `Rate limit hit for user ${login}` |
| `warn`  | Recoverable issues, degraded operation | `GROQ_API_KEY is not set — skipping AI generation`             |
| `info`  | Lifecycle events                       | `Background sync started`                                      |

### Redaction

Log identifiers and counts, not objects. When you must log an object, copy the fields you need instead of passing the whole thing:

```ts
console.error("[goals-sync] update failed", {
  userId: user.id,
  goalId: goal.id,
  status: res.status, // not res.headers, not the request body
});
```

Never log a caught error from `fetch` together with its request options: they can include the `Authorization` header.

### What Is Safe to Log

- **User identifiers** — internal `userId` or GitHub `login` (public)
- **Resource identifiers** — `repoId`, `goalId`, webhook ID
- **Counts and durations** — `cacheHits=42 durationMs=128`
- **Status codes and error messages** from GitHub, Supabase or AI providers, after checking they don't echo a token

### Reviewer Checklist

When reviewing a PR that adds or changes logging, confirm:

- [ ] No log call includes a token, secret, cookie, `Authorization` header or full request/response body
- [ ] `console.warn`/`console.error` calls are worth a Sentry event
- [ ] No secrets or PII appear in commit messages, PR descriptions or test fixtures

### Logging Scope

- **Client-side logging** (browser console, React error boundaries) — tokens never reach the client, so the main risk is server logs. Browser errors also go to Sentry when a DSN is set.
- **Analytics** (Microsoft Clarity on devtrack.live, Vercel Analytics where enabled) — governed by the [privacy policy](https://devtrack.live/privacy-policy), not this document.

---

## References

1. [Fix reported vulnerabilities — GitHub Docs](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/fix-reported-vulnerabilities)
2. [Add a security policy to your repository — GitHub Docs](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/add-security-policy)
3. [DevTrack Repository — GitHub](https://github.com/Priyanshu-byte-coder/devtrack)
