import { after, NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  dispatchActivityAlert,
  isActivityAlertEvent,
  ACTIVITY_ALERT_EVENTS,
} from "@/lib/webhooks";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { upstashRateLimitFixedWindow } from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

// The data is copied into every webhook delivery and its log row.
const MAX_BODY_BYTES = 8 * 1024;
const MAX_DATA_KEYS = 20;
const ALERTS_PER_HOUR = 10;

interface ActivityAlertBody {
  event: string;
  data?: Record<string, unknown>;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await getServerSession(authOptions);

  if (!session?.githubId || !session?.githubLogin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let body: ActivityAlertBody;
  try {
    body = JSON.parse(await readBoundedText(req, MAX_BODY_BYTES));
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const { event, data = {} } = body;

  if (!event || typeof event !== "string") {
    return NextResponse.json(
      {
        error: "Missing required field: event",
        validEvents: ACTIVITY_ALERT_EVENTS,
      },
      { status: 400 }
    );
  }

  if (!isActivityAlertEvent(event)) {
    return NextResponse.json(
      {
        error: `Invalid event '${event}'. Must be one of: ${ACTIVITY_ALERT_EVENTS.join(", ")}`,
        validEvents: ACTIVITY_ALERT_EVENTS,
      },
      { status: 400 }
    );
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return NextResponse.json(
      { error: "data must be an object" },
      { status: 400 }
    );
  }
  // Re-serialized numbers can be much longer than they were sent (1e20).
  if (
    Object.keys(data).length > MAX_DATA_KEYS ||
    JSON.stringify(data).length > MAX_BODY_BYTES
  ) {
    return NextResponse.json({ error: "data is too large" }, { status: 400 });
  }

  const limit = await upstashRateLimitFixedWindow({
    key: `activity-alert:${user.id}:${event}`,
    limit: ALERTS_PER_HOUR,
    windowSeconds: 60 * 60,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many activity alerts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfter ?? 3600) },
      }
    );
  }

  const payload = {
    ...data,
    github_login: session.githubLogin,
    triggered_at: new Date().toISOString(),
  };
  after(() => dispatchActivityAlert(user.id, event, payload));

  return NextResponse.json({
    success: true,
    event,
    message: `Activity alert '${event}' queued for dispatch`,
  });
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    events: ACTIVITY_ALERT_EVENTS,
    description:
      "Activity alert events trigger outbound webhooks when subscribed events occur in DevTrack.",
  });
}
