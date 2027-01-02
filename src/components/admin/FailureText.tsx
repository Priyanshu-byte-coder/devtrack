import type { Failure } from "./api";

/** What went wrong, inside a dialog. */
export default function FailureText({ failure }: { failure: Failure | null }) {
  if (!failure) return null;
  return (
    <p role="alert" className="adm-error">
      {failure.error}{" "}
      {failure.signIn && (
        // A new tab, so what was typed here isn't lost.
        <a
          href={failure.signIn}
          target="_blank"
          rel="noopener noreferrer"
          className="adm-link"
        >
          Sign in again in a new tab
        </a>
      )}
    </p>
  );
}
