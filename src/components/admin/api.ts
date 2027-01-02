import { toast } from "sonner";
import type { LinkField } from "@/lib/admin/links";
import { signInHref } from "@/lib/sign-in-href";

export interface Failure {
  ok: false;
  /** 0 when there was no answer. */
  status: number;
  error: string;
  /** What is wrong with each field of the "New link" form. */
  errors?: Partial<Record<LinkField, string>>;
  /** Where to sign in again, when the admin's last sign-in is too old. */
  signIn?: string;
}
export type Result = { ok: true; response: Response } | Failure;

/** Calls an /api/admin route. Never throws. */
export async function callAdmin(
  url: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  body?: object
): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: "Couldn't reach DevTrack. Check your connection and try again.",
    };
  }
  if (response.ok) return { ok: true, response };
  const answer = await response.json().catch(() => null);
  if (response.status === 401 && answer?.code === "sign_in_again")
    return {
      ok: false,
      status: 401,
      error: "Your admin sign-in is over a day old, so nothing was done.",
      // Comes back to the page that is open now.
      signIn: signInHref(window.location.pathname + window.location.search),
    };
  return {
    ok: false,
    status: response.status,
    error: answer?.error ?? "Something went wrong. Try again.",
    errors: answer?.errors,
  };
}

/** For a button without room for an error. A dialog uses FailureText. */
export function toastFailure({ error, signIn }: Failure) {
  toast.error(
    error,
    signIn
      ? {
          action: {
            label: "Sign in again",
            onClick: () => window.location.assign(signIn),
          },
        }
      : undefined
  );
}
