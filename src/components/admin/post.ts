import type { LinkField } from "@/lib/admin/links";

export type PostResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      errors?: Partial<Record<LinkField, string>>;
      /** The admin's GitHub sign-in is too old. */
      signIn: boolean;
    };

/** POSTs JSON to an /api/admin route. Never throws. */
export async function adminPost(
  url: string,
  body: unknown = {}
): Promise<PostResult> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true };
    const answer = await response.json().catch(() => null);
    return {
      ok: false,
      error: answer?.error ?? "Something went wrong. Try again.",
      errors: answer?.errors,
      signIn: answer?.code === "sign_in_again",
    };
  } catch {
    return {
      ok: false,
      error: "Couldn't reach DevTrack. Check your connection and try again.",
      signIn: false,
    };
  }
}
