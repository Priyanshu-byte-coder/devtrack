import Link from "@/components/Link";
import ProfileNotice from "@/components/profile/ProfileNotice";
import ProfileThemeWrapper from "@/components/ProfileThemeWrapper";

// Served with a real 404 status so private or unknown profiles are not indexed.
export default function ProfileNotFound() {
  return (
    <ProfileThemeWrapper>
      <ProfileNotice
        title="Profile Not Found"
        actions={
          <>
            <Link href="/leaderboard" className="nd-btn">
              Find a player
            </Link>
            <Link href="/" className="nd-btn nd-btn-alt">
              Back to home
            </Link>
          </>
        }
      >
        <p>This profile is not available or has not been made public.</p>
        <p>
          Is it yours? Turn on <b>Public Profile</b> in{" "}
          <Link href="/dashboard/settings" className="nd-link">
            Settings
          </Link>
          .
        </p>
      </ProfileNotice>
    </ProfileThemeWrapper>
  );
}
