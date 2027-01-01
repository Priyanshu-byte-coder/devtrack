import { NextRequest } from "next/server";
import { getClientIp } from "@/lib/rate-limit";
import { upstashRateLimitFixedWindow } from "@/lib/upstash-rest";

const WINDOW_SECONDS = 60 * 60; // 1 hour
const CONTACT_LIMIT = 3;

export type ContactRateLimitResult = {
  allowed: boolean;
  retryAfter?: number;
};

/** Counted in Redis so the limit holds across instances; memory otherwise. */
export async function checkContactRateLimit(
  ip: string
): Promise<ContactRateLimitResult> {
  // Without a trusted proxy every client resolves to "unknown"; avoid a single
  // shared 3/hour bucket locking out the entire contact form.
  if (!ip || ip === "unknown") return { allowed: true };

  return upstashRateLimitFixedWindow({
    key: `contact:${ip}`,
    limit: CONTACT_LIMIT,
    windowSeconds: WINDOW_SECONDS,
  });
}

export function getContactClientIp(req: NextRequest): string {
  // Platform-supplied req.ip is not client-controllable; forwarding headers are
  // delegated to getClientIp() so spoofed x-forwarded-for/x-real-ip are ignored
  // unless TRUSTED_PROXY authorizes that proxy.
  const directIp = (req as { ip?: unknown }).ip;
  if (typeof directIp === "string" && directIp.trim().length > 0) {
    return directIp.trim();
  }
  return getClientIp(req);
}
