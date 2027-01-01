/**
 * Unsubscribe endpoint for the weekly email digest.
 *
 * Every digest email contains a unique unsubscribe link:
 *   GET /api/unsubscribe?uid=<userId>&token=<hmac>
 *
 * GET only shows a confirmation page; POST (the page's button, or the mail
 * client's RFC 8058 one-click unsubscribe) is what opts the user out, so a
 * mail scanner that prefetches the link changes nothing.
 *
 * People get a page for every answer, errors included. A mail client's one-click
 * POST has no one to read a page, so it gets the bare status and JSON errors.
 * No answer says whether an account exists or was still subscribed.
 *
 * The HMAC token is deterministic (derived from the user ID and a server
 * secret) so no database row is needed to verify it.  This means:
 *   • Tokens work even after a database restore.
 *   • Old tokens in archived emails remain valid (idempotent unsubscribe).
 *   • A valid token for user A cannot unsubscribe user B.
 *
 * Security properties:
 *   • Token is verified with constant-time comparison (timingSafeEqual).
 *   • Missing or malformed tokens return 403 — not a redirect to a login page,
 *     which would expose the uid in a browser Referer header.
 *   • The uid parameter is validated to be a UUID before the DB update to
 *     prevent injection via malformed user IDs.
 */

import { NextResponse } from "next/server";
import { cacheDelete } from "@/lib/metrics-cache";
import { readBoundedText } from "@/lib/request-body";
import { supabaseAdmin } from "@/lib/supabase";
import { verifyUnsubscribeToken } from "@/lib/weekly-digest";

export const dynamic = "force-dynamic";

// Loose UUID format check — Supabase uses UUID v4 primary keys.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Both callers send one short form field. */
const MAX_BODY_BYTES = 4096;

const HTML_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  // The URL carries a signed token: keep it out of caches. No Referrer-Policy
  // here: `no-referrer` makes browsers send `Origin: null` with the form POST,
  // which the proxy's CSRF check rejects. The global
  // strict-origin-when-cross-origin policy already keeps the token out of
  // cross-site Referers.
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
} as const;

/**
 * Shows a confirmation page and changes nothing.
 *
 * Mail security gateways (Microsoft Defender Safe Links, Mimecast, Proofpoint,
 * …) fetch every link in an incoming email before the reader sees it. If this
 * GET opted the user out, those scanners would silently unsubscribe them, so
 * the opt-out only happens on POST: from the button on this page, or from the
 * mail client's one-click unsubscribe (RFC 8058).
 */
// Accept plain Request so the handler works with both Next.js (NextRequest)
// and plain fetch-compatible Request objects (e.g. in unit tests).
export async function GET(req: Request) {
  const link = verifyLink(req);
  if ("failure" in link) return failurePage(link.failure);

  const action = `/api/unsubscribe?uid=${encodeURIComponent(link.uid)}&token=${encodeURIComponent(link.token)}`;

  return new NextResponse(
    renderPage({
      title: "Unsubscribe from the weekly digest?",
      body: `
    <p>You will stop getting the weekly digest email from DevTrack.</p>
    <form method="POST" action="${escapeHtml(action)}">
      <input type="hidden" name="${CONFIRM_FIELD}" value="1">
      <button type="submit">Unsubscribe</button>
    </form>
    <p>Changed your mind? Just close this page.</p>`,
    }),
    { status: 200, headers: HTML_HEADERS }
  );
}

/**
 * Opts the user out.
 *
 * Two callers:
 *   • The mail client's one-click unsubscribe (RFC 8058). Gmail, Yahoo and
 *     others POST `List-Unsubscribe=One-Click` to the List-Unsubscribe header
 *     link; there's no page to show, so the status code is the answer.
 *   • The button on the GET confirmation page, which gets a human-readable
 *     confirmation.
 */
export async function POST(req: Request) {
  const form = new URLSearchParams(
    await readBoundedText(req, MAX_BODY_BYTES).catch(() => "")
  );
  const person = form.get(CONFIRM_FIELD) === "1";

  const link = verifyLink(req);
  const failure = "failure" in link ? link.failure : await optOut(link.uid);
  if (failure) return person ? failurePage(failure) : failureJson(failure);
  if (!person) return new NextResponse(null, { status: 200 });

  return new NextResponse(
    renderPage({
      title: "You have been unsubscribed",
      body: `
    <p>No more weekly digest emails. You can turn them back on in your settings.</p>
    <p class="row">
      <a class="button cyan" href="${escapeHtml(appUrl())}/dashboard/settings">Open settings</a>
      <a class="button gold" href="${escapeHtml(appUrl())}/leaderboard">See the leaderboard</a>
    </p>`,
    }),
    { status: 200, headers: HTML_HEADERS }
  );
}

/** Form field the confirmation page sends, to tell it apart from RFC 8058. */
const CONFIRM_FIELD = "confirm";

function appUrl(): string {
  return (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "");
}

interface Failure {
  status: 400 | 403 | 500;
  /** For the mail client. */
  error: string;
}

/** What a mail client's one-click unsubscribe gets. */
function failureJson({ status, error }: Failure) {
  return NextResponse.json({ error }, { status });
}

/** What a person gets. A bad link reads the same whatever is wrong with it. */
function failurePage({ status }: Failure) {
  const broken = status !== 500;
  return new NextResponse(
    renderPage({
      title: broken ? "This link doesn't work" : "That didn't go through",
      body: `
    <p>${
      broken
        ? "Open the unsubscribe link from your latest DevTrack email, or turn the weekly digest off in your settings."
        : "Nothing has changed yet. Go back and try again in a moment, or turn the weekly digest off in your settings."
    }</p>
    <p class="row">
      <a class="button cyan" href="${escapeHtml(appUrl())}/dashboard/settings">Open settings</a>
    </p>`,
    }),
    { status, headers: HTML_HEADERS }
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderPage({ title, body }: { title: string; body: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(title)} · DevTrack</title>
  <style>
    @font-face { font-family: "Jersey 10"; src: url("/fonts/jersey-10.woff2") format("woff2"); font-display: swap; }
    @font-face { font-family: "Chakra Petch"; src: url("/fonts/chakra-petch-600.ttf") format("truetype"); font-weight: 600; font-display: swap; }
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #020204; color: #f4f6ff;
           font: 600 18px/1.5 "Chakra Petch", system-ui, sans-serif; }
    main { max-width: 760px; margin: 0 auto; padding: 0 20px 64px; text-align: center; }
    img { display: block; width: calc(100% + 40px); height: auto; margin: 0 -20px; }
    h1 { margin: 8px 0 16px; text-wrap: balance; line-height: .9;
         font: 400 clamp(52px, 11vw, 96px)/.9 "Jersey 10", Impact, sans-serif; }
    p { margin: 0 auto 24px; max-width: 34em; }
    form { margin: 0 0 24px; }
    .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; max-width: none; }
    button, .button {
      display: inline-block; border: 0; padding: 14px 36px 18px; cursor: pointer;
      font: 400 36px/1 "Jersey 10", Impact, sans-serif; text-decoration: none;
      color: #021207; background: #2fdc6c;
      /* Stepped pixel corners. */
      clip-path: polygon(0 8px, 8px 8px, 8px 0, calc(100% - 8px) 0, calc(100% - 8px) 8px, 100% 8px,
        100% calc(100% - 8px), calc(100% - 8px) calc(100% - 8px), calc(100% - 8px) 100%,
        8px 100%, 8px calc(100% - 8px), 0 calc(100% - 8px)); }
    /* The other buttons are an outline: a dark copy of the shape on top. */
    .button { position: relative; isolation: isolate; font-size: 30px; padding: 14px 30px 17px;
      background: var(--c); color: var(--c); }
    .button::before { content: ""; position: absolute; inset: 5px; z-index: -1;
      background: #020204; clip-path: inherit; }
    .cyan { --c: #22d8ff; }
    .gold { --c: #ffbe2e; }
    button:hover, button:focus-visible { background: #ffffff; outline: 0; }
    .button:hover, .button:focus-visible { color: #020204; background: #ffffff; outline: 0; }
    .button:hover::before, .button:focus-visible::before { background: var(--c); }
  </style>
</head>
<body>
  <main>
    <img src="/email/letter.png" width="960" height="660" alt="">
    <h1>${escapeHtml(title)}</h1>${body}
  </main>
</body>
</html>`;
}

/** Validates the signed link; returns the uid and token, or what is wrong. */
function verifyLink(
  req: Request
): { uid: string; token: string } | { failure: Failure } {
  const { searchParams } = new URL(req.url);
  const uid = searchParams.get("uid");
  const token = searchParams.get("token");

  // ── Input validation ──────────────────────────────────────────────────────
  if (!uid || !token) {
    return { failure: { status: 400, error: "Missing uid or token" } };
  }

  // Validate uid format before using it in a database query.
  if (!UUID_RE.test(uid)) {
    return { failure: { status: 400, error: "Invalid uid" } };
  }

  // ── Token verification ────────────────────────────────────────────────────
  if (!verifyUnsubscribeToken(uid, token)) {
    return {
      failure: { status: 403, error: "Invalid or expired unsubscribe token" },
    };
  }

  return { uid, token };
}

/** Opts a verified user out, again or for the first time; null when it worked. */
async function optOut(uid: string): Promise<Failure | null> {
  const { error } = await supabaseAdmin
    .from("users")
    .update({ weekly_digest_opt_in: false })
    .eq("id", uid);

  if (error) {
    console.error("[unsubscribe] DB update failed:", error);
    return { status: 500, error: "Failed to process unsubscribe request" };
  }

  try {
    await cacheDelete(`settings:${uid}`);
  } catch (err) {
    console.error("[unsubscribe] Failed to invalidate settings cache:", err);
  }

  return null;
}
