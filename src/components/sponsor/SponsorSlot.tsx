import Link from "@/components/Link";
import { PLACEMENT_SPONSORS } from "@/lib/sponsor-links";

/**
 * The one sponsor placement. Shows the current placement sponsor, clearly
 * labelled, or a house ad for sponsoring DevTrack while the slot is open.
 */
export default function SponsorSlot({
  className = "",
}: {
  className?: string;
}) {
  const sponsor = PLACEMENT_SPONSORS[0];

  if (sponsor) {
    return (
      <aside
        aria-label="Sponsor"
        className={`flex flex-wrap items-center justify-between gap-5 ${className}`}
      >
        <div className="min-w-0">
          <p>Sponsored</p>
          <p className="nd-h3">{sponsor.name}</p>
          <p>{sponsor.tagline}</p>
        </div>
        <a
          href={sponsor.url}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className="nd-btn nd-btn-alt ![--line:var(--c-gold)]"
        >
          Visit
        </a>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Sponsor slot"
      className={`flex flex-wrap items-center justify-between gap-5 ${className}`}
    >
      <div className="min-w-0">
        <p className="nd-h3">Sponsor slot open</p>
        <p>Put your dev tool in front of developers who ship.</p>
      </div>
      <Link
        href="/sponsor"
        className="nd-btn nd-btn-alt ![--line:var(--c-gold)]"
      >
        Sponsor DevTrack
      </Link>
    </aside>
  );
}
