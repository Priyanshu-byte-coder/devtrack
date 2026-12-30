import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import KartScreen from "@/components/kart/KartScreen";
import "@/app/not-found.css";

// Served with a real 404 status so private or unknown profiles are not indexed.
export default function ProfileNotFound() {
  return (
    <main>
      <KartScreen scene="empty">
        <div className="kart-copy">
          <h1 className="nd-h1">Profile not found</h1>
          <p className="nd-note">
            It doesn&apos;t exist, or it&apos;s private. Yours?{" "}
            <Link href="/claim" rel="nofollow" className="nd-link">
              Make it public
            </Link>
          </p>
          <DevLookup />
          <div className="nd-row">
            <Link href="/leaderboard" className="nd-btn">
              Leaderboard
            </Link>
            <Link href="/" className="nd-btn nd-btn-alt">
              Home
            </Link>
          </div>
        </div>
      </KartScreen>
    </main>
  );
}
