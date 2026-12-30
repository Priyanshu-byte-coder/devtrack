import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import KartScreen from "@/components/kart/KartScreen";
import "./not-found.css";

export default function NotFound() {
  return (
    <main>
      <KartScreen scene="cliff">
        <div className="kart-copy">
          <h1 className="nd-h1">Page not found</h1>
          <DevLookup />
          <div className="nd-row">
            <Link href="/" className="nd-btn">
              Home
            </Link>
            <Link href="/leaderboard" className="nd-btn nd-btn-alt">
              Leaderboard
            </Link>
          </div>
        </div>
      </KartScreen>
    </main>
  );
}
