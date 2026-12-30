"use client";

import { useEffect } from "react";

/**
 * Signed-out visitors go straight to sign-in and come back to their recap.
 * The landing page stays in the HTML under this cover, so crawlers and link
 * previews (LinkedIn, X) still read the Year in Code title and card; a client
 * redirect rather than a server one keeps that.
 */
export default function WrappedSignInRedirect({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[var(--background)] px-4">
      {/* Also the way in when the redirect doesn't run (no JavaScript). */}
      <a
        href={href}
        className="font-pixel text-[11px] uppercase tracking-[0.22em] text-[var(--accent)]"
      >
        ▲ {label}
        <span className="px-blink" aria-hidden="true">
          _
        </span>
      </a>
    </div>
  );
}
