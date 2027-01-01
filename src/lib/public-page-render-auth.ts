/**
 * Lets the proxy tell the public-page handler's own render request from a
 * visitor who added `?_pub=1` to skip the cache. Server only: it is kept out
 * of public-page-cache.ts, which client code imports.
 */

import { createHmac } from "crypto";
import { safeCompare } from "@/lib/crypto";

export const INTERNAL_RENDER_HEADER = "x-devtrack-internal";

/** Derived from NEXTAUTH_SECRET so no new variable is needed. */
export function internalRenderToken(): string | null {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret)
    .update("public-page-render")
    .digest("base64url");
}

export function isInternalRender(headers: Headers): boolean {
  const token = internalRenderToken();
  const sent = headers.get(INTERNAL_RENDER_HEADER);
  return token !== null && sent !== null && safeCompare(sent, token);
}
