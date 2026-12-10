import { Github, Trophy } from "lucide-react";
import Link from "@/components/Link";
import { isDemoMode } from "@/lib/demo-mode";
import { SIGN_IN_HREF } from "./types";

/**
 * The hero's primary button. Under `pnpm dev:demo` there is no GitHub OAuth
 * app, so signing in would end on a GitHub 404: show the way into the sample
 * data instead, with a note on why sign-in is missing.
 */
export default function HeroSignInCta() {
  if (!isDemoMode()) {
    return (
      <a href={SIGN_IN_HREF} rel="nofollow" className="px-btn">
        <Github className="h-4 w-4" aria-hidden="true" />
        Sign in with GitHub
      </a>
    );
  }

  return (
    <>
      <Link href="/leaderboard" className="px-btn">
        <Trophy className="h-4 w-4" aria-hidden="true" />
        Explore the leaderboard
      </Link>
      {/* order-last + basis-full: its own line under both buttons. */}
      <p
        role="status"
        className="order-last basis-full px-1 text-sm leading-6 text-[var(--muted-foreground)]"
      >
        <span className="font-semibold text-[var(--accent)]">Demo mode:</span>{" "}
        sign-in is off because there is no GitHub OAuth app. See DEVELOPMENT.md
        to set one up.
      </p>
    </>
  );
}
