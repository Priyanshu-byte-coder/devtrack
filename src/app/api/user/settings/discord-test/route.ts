import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { isValidDiscordWebhookUrl, sendTestNotification } from "@/lib/discord";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { upstashRateLimitFixedWindow } from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.githubLogin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let raw: string;
  try {
    raw = await readBoundedText(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const webhookUrl =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as { webhookUrl?: unknown }).webhookUrl
      : undefined;

  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    return NextResponse.json(
      { error: "Invalid Discord Webhook URL" },
      { status: 400 }
    );
  }

  const limit = await upstashRateLimitFixedWindow({
    key: `discord-test:${session.githubLogin}`,
    limit: 5,
    windowSeconds: 10 * 60,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many test messages. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfter ?? 600) },
      }
    );
  }

  try {
    await sendTestNotification(webhookUrl, session.githubLogin);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Discord test notification error:", error);
    return NextResponse.json(
      { error: "Failed to send notification to Discord" },
      { status: 502 }
    );
  }
}
