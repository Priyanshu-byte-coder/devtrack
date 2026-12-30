import Link from "@/components/Link";
import { isDemoMode } from "@/lib/demo-mode";
import { SIGN_IN_HREF } from "./types";

/**
 * "Sign in with GitHub". Under `pnpm dev:demo` there is no GitHub OAuth app,
 * so signing in would end on a GitHub 404: show the way into the sample data
 * instead, with a note on why sign-in is missing.
 */
export default function HeroSignInCta({
  className = "nd-btn",
}: {
  className?: string;
}) {
  if (!isDemoMode()) {
    return (
      <a href={SIGN_IN_HREF} className={className}>
        Sign in with GitHub
      </a>
    );
  }

  return (
    <>
      <Link href="/leaderboard" className={className}>
        Explore the leaderboard
      </Link>
      {/* order-last + basis-full: its own line under the other links. */}
      <p role="status" className="nd-note order-last basis-full">
        <b>Demo mode:</b> sign-in is off because there is no GitHub OAuth app.
        See DEVELOPMENT.md to set one up.
      </p>
    </>
  );
}
