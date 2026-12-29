import { Github, Trophy } from "lucide-react";
import Link from "@/components/Link";
import { isDemoMode } from "@/lib/demo-mode";
import { SIGN_IN_HREF } from "../arcade/types";
import css from "./landing.module.css";

/**
 * Sign in with GitHub. Under `pnpm dev:demo` there is no GitHub OAuth app, so
 * signing in would end on a GitHub 404: show the way into the sample data
 * instead, with a note on why sign-in is missing.
 */
export default function SignInCta({ primary = false }: { primary?: boolean }) {
  const look = primary ? css.primary : css.button;
  if (!isDemoMode()) {
    return (
      <a href={SIGN_IN_HREF} className={look}>
        <Github size={18} aria-hidden="true" />
        Sign in with GitHub
      </a>
    );
  }

  return (
    <>
      <Link href="/leaderboard" className={look}>
        <Trophy size={18} aria-hidden="true" />
        Explore the leaderboard
      </Link>
      <p role="status" className={css.demo}>
        <b>Demo mode:</b> sign-in is off because there is no GitHub OAuth app.
        See DEVELOPMENT.md to set one up.
      </p>
    </>
  );
}
