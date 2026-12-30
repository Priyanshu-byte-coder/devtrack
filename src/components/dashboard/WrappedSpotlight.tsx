import Link from "@/components/Link";

/** A strip of tape across the page that opens Year in Code (Wrapped). */
export default function WrappedSpotlight() {
  const year = new Date().getFullYear();
  return (
    <Link href="/wrapped" className="hq-tape nd-bleed">
      <span>Your {year} Year in Code is ready</span>
      <b>Play</b>
    </Link>
  );
}
