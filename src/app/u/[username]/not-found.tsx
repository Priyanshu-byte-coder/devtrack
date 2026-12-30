import Link from "@/components/Link";
import KartScreen from "@/components/kart/KartScreen";

// Served with a real 404 status so private or unknown profiles are not indexed.
export default function ProfileNotFound() {
  return (
    <main>
      <KartScreen scene="empty">
        <div className="kart-copy">
          <h1 className="nd-h1">Profile not found</h1>
          <p className="nd-note">
            It doesn&apos;t exist, or it&apos;s private. Yours? Turn on{" "}
            <strong>Public Profile</strong> in{" "}
            <Link href="/dashboard/settings" className="nd-link">
              Settings
            </Link>
            .
          </p>
          <Link href="/" className="nd-btn">
            Home
          </Link>
        </div>
      </KartScreen>
    </main>
  );
}
