import Link from "@/components/Link";
import KartScreen from "@/components/kart/KartScreen";

export default function NotFound() {
  return (
    <main>
      <KartScreen scene="cliff">
        <div className="kart-copy">
          <h1 className="nd-h1">Page not found</h1>
          <div className="nd-row">
            <Link href="/" className="nd-btn">
              Home
            </Link>
            <Link href="/dashboard" className="nd-btn nd-btn-alt">
              Dashboard
            </Link>
          </div>
        </div>
      </KartScreen>
    </main>
  );
}
