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
import { supabaseAdmin } from "@/lib/supabase";
import { verifyUnsubscribeToken } from "@/lib/weekly-digest";

export const dynamic = "force-dynamic";

// Loose UUID format check — Supabase uses UUID v4 primary keys.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if ("failure" in link) return link.failure;

  const action = `/api/unsubscribe?uid=${encodeURIComponent(link.uid)}&token=${encodeURIComponent(link.token)}`;

  return new NextResponse(
    renderPage({
      title: "Unsubscribe from the weekly digest?",
      icon: "&#x2709;&#xFE0F;",
      body: `
    <p>
      You will stop receiving the weekly coding digest email from DevTrack.
    </p>
    <form method="POST" action="${escapeHtml(action)}">
      <input type="hidden" name="${CONFIRM_FIELD}" value="1">
      <button type="submit">Unsubscribe</button>
    </form>
    <p class="small">
      Changed your mind? Just close this page.
    </p>`,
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
  const link = verifyLink(req);
  if ("failure" in link) return link.failure;

  const failure = await optOut(link.uid);
  if (failure) return failure;

  const form = new URLSearchParams(await req.text().catch(() => ""));
  if (form.get(CONFIRM_FIELD) !== "1") {
    return new NextResponse(null, { status: 200 });
  }

  const appUrl = (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "");
  const settingsUrl = `${appUrl}/settings`;

  return new NextResponse(
    renderPage({
      title: "You have been unsubscribed",
      icon: "&#x2705;",
      body: `
    <p>
      You will no longer receive weekly coding digest emails from DevTrack.
    </p>
    <p>
      You can re-enable the digest at any time in your
      <a href="${escapeHtml(settingsUrl)}">account settings</a>.
    </p>`,
    }),
    { status: 200, headers: HTML_HEADERS }
  );
}

/** Form field the confirmation page sends, to tell it apart from RFC 8058. */
const CONFIRM_FIELD = "confirm";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderPage({
  title,
  icon,
  body,
}: {
  title: string;
  icon: string;
  body: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${escapeHtml(title)} · DevTrack</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 40px 20px;
           background: #f1f5f9; color: #0f172a; display: flex;
           justify-content: center; }
    .card { background: #fff; border-radius: 12px; padding: 40px;
            max-width: 480px; width: 100%;
            box-shadow: 0 1px 3px rgba(0,0,0,.1); text-align: center; }
    h1 { margin: 0 0 12px 0; font-size: 22px; }
    p  { margin: 0 0 16px 0; color: #475569; line-height: 1.6; }
    .small { font-size: 14px; }
    a  { color: #2563eb; text-decoration: none; }
    a:hover { text-decoration: underline; }
    form { margin: 0 0 16px 0; }
    button { font: inherit; font-weight: 600; color: #fff; background: #dc2626;
             border: 0; border-radius: 8px; padding: 10px 24px; cursor: pointer; }
    button:hover { background: #b91c1c; }
    button:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
  </style>
</head>
<body>
  <main class="card">
    <p style="font-size: 48px; margin: 0 0 16px;" aria-hidden="true">${icon}</p>
    <h1>${escapeHtml(title)}</h1>${body}
  </main>
</body>
</html>`;
}

/** Validates the signed link; returns the uid and token, or an error response. */
function verifyLink(
  req: Request
): { uid: string; token: string } | { failure: NextResponse } {
  const { searchParams } = new URL(req.url);
  const uid = searchParams.get("uid");
  const token = searchParams.get("token");

  // ── Input validation ──────────────────────────────────────────────────────
  if (!uid || !token) {
    return {
      failure: NextResponse.json(
        { error: "Missing uid or token" },
        { status: 400 }
      ),
    };
  }

  // Validate uid format before using it in a database query.
  if (!UUID_RE.test(uid)) {
    return {
      failure: NextResponse.json({ error: "Invalid uid" }, { status: 400 }),
    };
  }

  // ── Token verification ────────────────────────────────────────────────────
  if (!verifyUnsubscribeToken(uid, token)) {
    return {
      failure: NextResponse.json(
        { error: "Invalid or expired unsubscribe token" },
        { status: 403 }
      ),
    };
  }

  return { uid, token };
}

/** Opts a verified user out; returns a response only on failure. */
async function optOut(uid: string): Promise<NextResponse | null> {
  const { error } = await supabaseAdmin
    .from("users")
    .update({ weekly_digest_opt_in: false })
    .eq("id", uid);

  if (error) {
    console.error("[unsubscribe] DB update failed:", error);
    return NextResponse.json(
      { error: "Failed to process unsubscribe request" },
      { status: 500 }
    );
  }

  try {
    await cacheDelete(`settings:${uid}`);
  } catch (err) {
    console.error("[unsubscribe] Failed to invalidate settings cache:", err);
  }

  return null;
}
