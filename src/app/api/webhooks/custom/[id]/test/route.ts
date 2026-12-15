import { randomUUID } from "crypto";
import { safeWebhookFetch } from "@/lib/safe-webhook-fetch";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser, AppUser } from "@/lib/resolve-user";
import { decryptSecretKey, signPayload } from "@/lib/webhooks";
import { isSafeUrl } from "@/lib/ssrf-protection";
import { encodeWebhookBody } from "@/lib/webhook-body";

export const dynamic = "force-dynamic";

async function requireUser(): Promise<{ user: AppUser } | { error: Response }> {
  const session = await getServerSession(authOptions);

  if (!session?.githubId || !session?.githubLogin) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);

  if (!userRow) {
    return {
      error: Response.json({ error: "User not found" }, { status: 404 }),
    };
  }

  return { user: userRow };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const result = await requireUser();
  if ("error" in result) return result.error;

  const { id } = await params;

  const { data: webhook, error: webhookError } = await supabaseAdmin
    .from("webhook_configs")
    .select("id, url, secret_key, secret_iv, content_type")
    .eq("id", id)
    .eq("user_id", result.user.id)
    .single();

  if (webhookError && webhookError.code !== "PGRST116") {
    console.error("Failed to fetch webhook:", webhookError);
    return Response.json({ error: "Failed to fetch webhook" }, { status: 500 });
  }

  if (!webhook) {
    return Response.json({ error: "Webhook not found" }, { status: 404 });
  }

  const secret = decryptSecretKey(webhook.secret_key, webhook.secret_iv);
  if (!secret) {
    return Response.json(
      { error: "Failed to decrypt webhook secret" },
      { status: 500 }
    );
  }

  const safe = await isSafeUrl(webhook.url);
  if (!safe) {
    return Response.json(
      {
        error:
          "Webhook URL is not allowed. Private, loopback, and internal addresses are blocked.",
      },
      { status: 400 }
    );
  }

  const testPayload = {
    event: "test",
    timestamp: new Date().toISOString(),
    data: {
      message: "This is a test webhook delivery from DevTrack",
      webhookId: webhook.id,
      userId: result.user.id,
      test: true,
    },
  };

  const contentType = webhook.content_type ?? "application/json";
  const body = encodeWebhookBody(JSON.stringify(testPayload), contentType);
  const signature = signPayload(body, secret);
  // One id per delivery, also the id of its log row.
  const deliveryId = randomUUID();

  let statusCode: number | undefined;
  let success: boolean;
  let errorMessage: string | undefined;
  let responseBody: string | undefined;

  try {
    const response = await safeWebhookFetch(webhook.url, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
        "X-Webhook-Signature": `sha256=${signature}`,
        "X-Webhook-Event": "test",
        "X-Webhook-Delivery-Id": deliveryId,
        "X-Webhook-Id": webhook.id,
      },
      body,
      signal: AbortSignal.timeout(15000),
    });

    statusCode = response.status;
    success = response.ok;
    responseBody = await response.text().catch(() => undefined);

    await supabaseAdmin.from("webhook_deliveries").insert({
      id: deliveryId,
      webhook_id: id,
      event: "test",
      payload: testPayload,
      status_code: statusCode,
      success,
      error_message: success ? null : `HTTP ${statusCode}`,
    });
  } catch (err) {
    success = false;
    errorMessage = err instanceof Error ? err.message : "Unknown error";

    await supabaseAdmin.from("webhook_deliveries").insert({
      id: deliveryId,
      webhook_id: id,
      event: "test",
      payload: testPayload,
      success: false,
      error_message: errorMessage,
    });
  }

  return Response.json({
    success,
    statusCode,
    error: errorMessage,
    responseBody,
    message: success
      ? "Test webhook delivered successfully"
      : "Test webhook delivery failed",
  });
}
