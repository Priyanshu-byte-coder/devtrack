import Link from "@/components/Link";
import { SIGN_IN_HREF } from "./types";

/** "Sign up with GitHub": signing in for the first time creates the account. */
export default function HeroSignInCta() {
  return (
    <Link href={SIGN_IN_HREF} className="nd-btn">
      {/* The GitHub mark. */}
      <svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M8 0a8 8 0 0 0-2.5 15.6c.4 0 .5-.2.5-.4v-1.4c-2.200.5-2.700-1-2.700-1-.4-.9-.9-1.200-.9-1.200-.7-.5 0-.5 0-.5.8 0 1.200.8 1.200.8.7 1.200 1.900.9 2.300.7 0-.5.3-.9.5-1.100-1.800-.2-3.600-.9-3.600-4 0-.9.3-1.600.8-2.100 0-.2-.4-1 .1-2.100 0 0 .7-.2 2.200.8a7.500 7.500 0 0 1 4 0c1.500-1 2.200-.8 2.200-.8.4 1.100.1 1.900.1 2.100.5.6.8 1.300.8 2.100 0 3.100-1.900 3.700-3.700 3.900.3.3.6.8.6 1.500v2.200c0 .2.1.5.6.4A8 8 0 0 0 8 0Z"
        />
      </svg>
      Sign up with GitHub
    </Link>
  );
}
