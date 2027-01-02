import "server-only";
import { cookies } from "next/headers";
import { parseTouch, TOUCH_COOKIE, type Touch } from "@/lib/acquisition";
import { supabaseAdmin } from "@/lib/supabase";

/**
 * Reads where this visitor came from and deletes the cookie, for returning
 * members too. Never throws: signing in matters more.
 */
export async function takeTouch(): Promise<Touch | null> {
  try {
    const jar = await cookies();
    const raw = jar.get(TOUCH_COOKIE)?.value;
    if (raw === undefined) return null;
    jar.delete(TOUCH_COOKIE);
    return parseTouch(raw);
  } catch {
    return null;
  }
}

/**
 * Saves where a new account came from; the database ignores accounts that
 * aren't new. Also call it without a touch, which records "unknown". Never
 * throws.
 */
export async function recordSignupSource(
  userId: string,
  touch: Touch | null
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.rpc("record_signup_source", {
      p_user_id: userId,
      p: touch ?? {},
    });
    if (error) console.error("[signup-source] Could not be saved:", error.code);
  } catch (error) {
    console.error("[signup-source] Could not be saved:", error);
  }
}
