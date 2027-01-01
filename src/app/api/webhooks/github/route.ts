import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { verifyGitHubSignature } from "@/lib/crypto";
import { logError } from "@/lib/error-handler";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";
import { invalidatePublicProfile } from "@/lib/public-profile-tags";
import {
  getUpstashConfig,
  upstashTryAcquireLock,
  upstashReleaseLock,
} from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

const SIGNATURE_HEADER = "x-hub-signature-256";
const GITHUB_EVENT_HEADER = "x-github-event";
const DELIVERY_HEADER = "x-github-delivery";
const REPLAY_WINDOW_MS = 5 * 60 * 1000;
const REPLAY_WINDOW_SECONDS = Math.ceil(REPLAY_WINDOW_MS / 1000);
const REPLAY_KEY_PREFIX = "webhook:github:delivery:";

const recentDeliveries = new Map<
  string,
  { token: string; timestamp: number }
>();
const MAX_DELIVERY_ID_LENGTH = 64;
const MAX_TRACKED_DELIVERIES = 5_000;

interface DeliveryReservation {
  deliveryId: string;
  token: string;
  backend: "redis" | "memory";
}

interface GitHubPushPayload {
  after?: string;
  commits?: Array<unknown>;
  pusher?: {
    name?: string;
  };
  repository?: {
    full_name?: string;
  };
  sender?: {
    login?: string;
  };
}

function recordMemoryDelivery(deliveryId: string, token: string): boolean {
  const now = Date.now();

  for (const [id, reservation] of recentDeliveries) {
    if (now - reservation.timestamp > REPLAY_WINDOW_MS) {
      recentDeliveries.delete(id);
    }
  }

  if (recentDeliveries.has(deliveryId)) return false;

  while (recentDeliveries.size >= MAX_TRACKED_DELIVERIES) {
    const oldest = recentDeliveries.keys().next().value;
    if (oldest === undefined) break;
    recentDeliveries.delete(oldest);
  }

  recentDeliveries.set(deliveryId, { token, timestamp: now });
  return true;
}

async function reserveDelivery(
  deliveryId: string | null
): Promise<DeliveryReservation | null> {
  if (
    !deliveryId ||
    !deliveryId.trim() ||
    deliveryId.length > MAX_DELIVERY_ID_LENGTH
  ) {
    return null;
  }

  const token = globalThis.crypto.randomUUID();
  const key = `${REPLAY_KEY_PREFIX}${deliveryId}`;

  if (getUpstashConfig()) {
    const acquired = await upstashTryAcquireLock({
      key,
      ttlSeconds: REPLAY_WINDOW_SECONDS,
      value: token,
    });

    if (acquired === true) {
      return { deliveryId, token, backend: "redis" };
    }

    if (acquired === false) return null;
  }

  if (!recordMemoryDelivery(deliveryId, token)) return null;

  return { deliveryId, token, backend: "memory" };
}

async function releaseDeliveryReservation(
  reservation: DeliveryReservation
): Promise<void> {
  if (reservation.backend === "redis") {
    await upstashReleaseLock({
      key: `${REPLAY_KEY_PREFIX}${reservation.deliveryId}`,
      value: reservation.token,
    });
    return;
  }

  const current = recentDeliveries.get(reservation.deliveryId);
  if (current?.token === reservation.token) {
    recentDeliveries.delete(reservation.deliveryId);
  }
}

function isConfirmedNoWriteError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const code = "code" in error ? error.code : undefined;

  if (typeof code !== "string") return false;

  // Connection exceptions and these transaction codes have uncertain outcomes.
  if (code.startsWith("08") || code === "40003") return false;

  return /^[0-9A-Z]{5}$/.test(code) || /^PGRST\d{3}$/.test(code);
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function getPushActor(payload: GitHubPushPayload): string | null {
  return payload.sender?.login ?? payload.pusher?.name ?? null;
}

async function markUserMetricsStale(githubLogin: string) {
  const updatedAt = new Date().toISOString();
  const loginPattern = escapeIlikePattern(githubLogin);

  const { data: primaryUser, error: primaryError } = await supabaseAdmin
    .from("users")
    .update({ updated_at: updatedAt })
    .ilike("github_login", loginPattern)
    .select("id, github_id, github_login")
    .maybeSingle();

  if (primaryError) throw primaryError;

  if (primaryUser) {
    return {
      userId: primaryUser.id as string,
      githubId: primaryUser.github_id ? String(primaryUser.github_id) : null,
      githubLogin: (primaryUser.github_login as string | null) ?? githubLogin,
      primaryGithubId: null as string | null,
      primaryGithubLogin: null as string | null,
      accountType: "primary" as const,
    };
  }

  const { data: linkedAccount, error: linkedError } = await supabaseAdmin
    .from("user_github_accounts")
    .select("user_id, github_id, github_login")
    .ilike("github_login", loginPattern)
    .maybeSingle();

  if (linkedError) throw linkedError;

  if (!linkedAccount?.user_id) return null;

  const { data: ownerUser, error: updateError } = await supabaseAdmin
    .from("users")
    .update({ updated_at: updatedAt })
    .eq("id", linkedAccount.user_id)
    .select("github_id, github_login")
    .maybeSingle();

  if (updateError) throw updateError;

  return {
    userId: linkedAccount.user_id as string,
    githubId: linkedAccount.github_id ? String(linkedAccount.github_id) : null,
    githubLogin: (linkedAccount.github_login as string | null) ?? githubLogin,
    primaryGithubId: ownerUser?.github_id ? String(ownerUser.github_id) : null,
    primaryGithubLogin: (ownerUser?.github_login as string | null) ?? null,
    accountType: "linked" as const,
  };
}

export async function POST(req: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: "GitHub webhook secret is not configured" },
      { status: 500 }
    );
  }

  const body = await req.text();
  const signature = req.headers.get(SIGNATURE_HEADER);
  const deliveryId = req.headers.get(DELIVERY_HEADER);

  // Signature first: unsigned requests must not be recorded as deliveries,
  // or anyone could fill the replay map (and block a real delivery's ID).
  if (!verifyGitHubSignature(body, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const reservation = await reserveDelivery(deliveryId);

  if (!reservation) {
    return NextResponse.json(
      { error: "Replay request detected" },
      { status: 401 }
    );
  }

  const event = req.headers.get(GITHUB_EVENT_HEADER);
  if (event !== "push") {
    return NextResponse.json({ received: true });
  }

  let payload: GitHubPushPayload;
  try {
    payload = JSON.parse(body) as GitHubPushPayload;
  } catch (e) {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const githubLogin = getPushActor(payload);
  if (!githubLogin) {
    return NextResponse.json({ received: true }, { status: 200 });
  }

  let staleResult: Awaited<ReturnType<typeof markUserMetricsStale>>;
  try {
    staleResult = await markUserMetricsStale(githubLogin);
  } catch (error) {
    logError(error, {
      endpoint: "/api/webhooks/github",
      operation: "mark_metrics_stale",
      userId: githubLogin,
      additionalContext: {
        repository: payload.repository?.full_name,
        commitCount: payload.commits?.length,
      },
    });

    if (isConfirmedNoWriteError(error)) {
      await releaseDeliveryReservation(reservation);
    }

    return NextResponse.json(
      { error: "Failed to trigger metric refresh" },
      { status: 500 }
    );
  }

  if (staleResult) {
    const cacheIds = new Set(
      [
        staleResult.userId,
        staleResult.githubId,
        staleResult.primaryGithubId,
        staleResult.githubLogin,
        staleResult.primaryGithubLogin,
        githubLogin,
      ].filter((value): value is string => Boolean(value))
    );

    await Promise.all(
      [...cacheIds].map((id) => invalidateUserMetricsCache(id))
    );

    const profileLogins = new Set(
      [staleResult.githubLogin, staleResult.primaryGithubLogin, githubLogin]
        .filter((value): value is string => Boolean(value))
        .map((value) => value.toLowerCase())
    );

    for (const login of profileLogins) {
      invalidatePublicProfile(login);
      revalidatePath(`/u/${login}`);
    }
    revalidatePath("/dashboard");
  }

  return NextResponse.json({ received: true });
}
