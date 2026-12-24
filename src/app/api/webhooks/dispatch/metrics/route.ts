import { NextResponse } from "next/server";
import { safeCompare } from "@/lib/crypto";
import { dispatchToAllWebhooks } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  const expectedToken = process.env.WEBHOOK_DISPATCH_SECRET;

  if (
    !expectedToken ||
    !authHeader ||
    !safeCompare(authHeader, `Bearer ${expectedToken}`)
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const { userId, metrics } = body;

  if (!userId) {
    return NextResponse.json(
      { error: "Missing required field: userId" },
      { status: 400 }
    );
  }

  try {
    await dispatchToAllWebhooks(userId, "metrics.updated", {
      timestamp: new Date().toISOString(),
      metrics: metrics || {},
    });

    return NextResponse.json({
      success: true,
      event: "metrics.updated",
    });
  } catch (err) {
    console.error("Failed to dispatch metrics.updated:", err);
    return NextResponse.json(
      { error: "Failed to dispatch webhook" },
      { status: 500 }
    );
  }
}

// No GET handler on purpose: a link opened by a signed-in user must not be
// able to fire their webhooks (GET requests carry the SameSite=Lax cookie).
