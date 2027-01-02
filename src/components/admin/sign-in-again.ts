import { signInHref } from "@/lib/sign-in-href";

/** True for the answer of withAdmin() to a sign-in that is over a day old. */
export const needsSignIn = (response: Response, body: unknown) =>
  response.status === 401 &&
  (body as { code?: unknown } | null)?.code === "sign_in_again";

/** The sign-in page, which comes back to the page that is open now. */
export const signInAgainHref = () =>
  signInHref(window.location.pathname + window.location.search);
