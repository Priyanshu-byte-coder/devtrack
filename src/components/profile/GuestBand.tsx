import DevLookup from "@/components/landing/arcade/DevLookup";
import "./guest-band.css";

/** /claim sends new members on to their own profile, where their rank is. */
const JOIN_HREF = "/api/auth/signin/github?callbackUrl=/claim";

/**
 * Asks signed-out visitors of a member's profile to join. README badges and
 * shared cards land here, so for many it is their first page. The CDN keeps
 * one copy for everyone who is signed out: nothing personal goes in here.
 */
export default function GuestBand() {
  return (
    <section className="pf-join nd-bleed" aria-labelledby="join-heading">
      <p className="pf-join__rank" aria-hidden="true">
        #?
      </p>
      <div>
        <h2 id="join-heading" className="nd-h2">
          What&apos;s your rank?
        </h2>
        <a href={JOIN_HREF} rel="nofollow" className="nd-btn">
          Sign in with GitHub
        </a>
      </div>
      <DevLookup />
    </section>
  );
}
