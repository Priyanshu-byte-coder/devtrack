import Link from "@/components/Link";
import board from "@/components/leaderboard/board.module.css";
import city from "@/components/city/city.module.css";
import { PLACEMENT_SPONSORS } from "@/lib/sponsor-links";

/**
 * The one sponsor placement. Shows the current placement sponsor, clearly
 * labelled, or a house ad for sponsoring DevTrack while the slot is open.
 */
export default function SponsorSlot() {
  const sponsor = PLACEMENT_SPONSORS[0];

  return (
    <aside
      aria-label={sponsor ? "Sponsor" : "Sponsor slot"}
      className={board.sponsor}
    >
      <p>
        <span className={board.small}>
          {sponsor ? "Sponsored" : "Sponsor slot open"}
        </span>
        <br />
        {sponsor ? (
          <>
            <b>{sponsor.name}</b> · {sponsor.tagline}
          </>
        ) : (
          "Put your dev tool in front of developers who ship."
        )}
      </p>
      {sponsor ? (
        <a
          href={sponsor.url}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className={city.button}
        >
          Visit
        </a>
      ) : (
        <Link href="/sponsor" className={city.button}>
          Sponsor DevTrack
        </Link>
      )}
    </aside>
  );
}
