import Link from "@/components/Link";
import { frameToPaths } from "@/components/buddy/sprites";
import { YearGrid } from "@/components/profile/Activity";
import Languages from "@/components/profile/Languages";
import PlayerCard from "@/components/profile/PlayerCard";
import ProfileChips from "@/components/profile/ProfileChips";
import RepoRows from "@/components/profile/RepoRows";
import StreakBand from "@/components/profile/StreakBand";
import ShareProfileSection from "@/components/ShareProfileSection";
import CardFrame from "@/components/profile/CardFrame";
import {
  evaluateHallOfFame,
  medalCount,
} from "@/lib/gamification/achievements";
import { SHARE_CARD_SIZE, ShareCard } from "@/lib/gamification/share-card";
import { formatDate } from "@/lib/date-utils";
import type {
  GuestProfile,
  GuestScoreEstimate,
} from "@/lib/guest-profile-model";

const fmt = new Intl.NumberFormat("en-US");

interface GuestProfileViewProps {
  profile: GuestProfile;
  /** Score, tier and XP. No rank: that unlocks when they sign up. */
  estimate: GuestScoreEstimate | null;
  profileUrl: string;
  /** Signed-in viewer's login, if any. */
  viewerLogin: string | null;
  locale?: string;
}

/**
 * Profile for a GitHub user who hasn't joined DevTrack: their public GitHub
 * activity and an invitation to claim the page. Their rank stays locked until
 * they sign up.
 */
export default function GuestProfileView({
  profile,
  estimate,
  profileUrl,
  viewerLogin,
  locale = "en",
}: GuestProfileViewProps) {
  const githubSince = formatDate(profile.githubSince, locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const claimHref = `/claim?login=${encodeURIComponent(profile.login.toLowerCase())}`;
  const compareHref = viewerLogin
    ? `/compare/${encodeURIComponent(viewerLogin)}-vs-${encodeURIComponent(profile.login)}`
    : null;

  const canonical = profile.login.toLowerCase();
  const { login, lifetime, streak } = profile;
  // Without the all-time totals the count would be far too low.
  const badgeTiers = profile.partial
    ? 0
    : medalCount(
        evaluateHallOfFame({ ...lifetime, bestStreak: streak.longest })
      );

  return (
    // data-guest-profile tells the page cache it may keep this for a week. A
    // copy without all-time totals gets the shorter profile lifetime instead.
    <main
      data-guest-profile={profile.partial ? undefined : ""}
      className="nd-frame pf"
      data-tier={estimate?.tier ?? "none"}
    >
      <PlayerCard
        login={login}
        status="Not on DevTrack yet"
        name={profile.name}
        bio={profile.bio}
        tier={estimate?.tier ?? null}
        xp={estimate?.xp ?? null}
        stats={[
          { label: "Rank", value: "?", note: "locked" },
          {
            label: "Contributions, 1 year",
            value: fmt.format(profile.yearContributions),
          },
          { label: "Day streak", value: streak.current },
        ]}
        days={profile.calendar}
        unit="contribution"
        chips={
          <ProfileChips
            login={login}
            hasSponsorsListing={profile.hasSponsorsListing}
            facts={[`On GitHub since ${githubSince}`]}
          />
        }
        actions={
          <>
            <Link href={claimHref} rel="nofollow" className="nd-btn">
              Is this you? Claim it
            </Link>
            <Link
              href={
                compareHref ?? `/compare?vs=${encodeURIComponent(canonical)}`
              }
              rel={compareHref ? undefined : "nofollow"}
              className="nd-btn nd-btn-alt"
            >
              Duel
            </Link>
            <a href="#share" className="nd-btn nd-btn-alt pf-line-gold">
              Share
            </a>
          </>
        }
      />

      {/* The locked rank is the hook */}
      <section aria-labelledby="claim-heading" className="pf-claim">
        <CardFrame {...SHARE_CARD_SIZE} label={`@${login}'s card: rank locked`}>
          <ShareCard data={{ state: "locked", login }} art="/og/art/ask.png" />
        </CardFrame>
        <div>
          <h2 id="claim-heading" className="nd-h2">
            <Padlock />
            Rank locked
          </h2>
          {badgeTiers > 0 && (
            <p className="pf-claim__start">
              You would start with about <b>{badgeTiers}</b> badge{" "}
              {badgeTiers === 1 ? "tier" : "tiers"}
            </p>
          )}
          <p>
            If you are @{login}, sign in with GitHub to see your rank
            {estimate && ` among ${fmt.format(estimate.total)} players`}, keep
            your{estimate ? ` ${fmt.format(estimate.xp)} XP` : " XP"} and tier,
            count private contributions and get README badges. Only the owner of
            the GitHub account can claim it.
          </p>
          <div className="nd-row">
            <Link href={claimHref} rel="nofollow" className="nd-btn">
              Is this you? Sign in to see your rank
            </Link>
            <Link href="/leaderboard" className="nd-btn nd-btn-alt">
              See the leaderboard
            </Link>
          </div>
        </div>
      </section>
      {/* Plain statement of what this page is, for visitors and reviewers. */}
      <p className="pf-about">
        This page is generated automatically from @{login}&apos;s public GitHub
        activity. It is not run, verified or endorsed by @{login} or by GitHub,
        and DevTrack never asks for a GitHub password.
      </p>

      <section className="nd-section" aria-labelledby="calendar-heading">
        <h2 id="calendar-heading" className="nd-h2">
          {fmt.format(profile.yearContributions)} contributions in the last year
        </h2>
        {profile.calendar.length === 0 ? (
          <p className="pf-empty">No public contributions.</p>
        ) : (
          <YearGrid days={profile.calendar} />
        )}
      </section>

      <StreakBand
        current={streak.current}
        others={[
          { label: "Longest, 1 year", value: fmt.format(streak.longest) },
          {
            label: "Active days, 1 year",
            value: fmt.format(profile.activeDays),
          },
        ]}
      />

      <section className="nd-section" aria-labelledby="records-heading">
        <h2 id="records-heading" className="nd-h2">
          All-time records
        </h2>
        <ul className="nd-stats pf-numbers">
          {[
            { label: "Commits", value: lifetime.commits },
            { label: "Pull requests", value: lifetime.prs },
            { label: "Code reviews", value: lifetime.reviews },
            { label: "Followers", value: profile.followers },
          ].map((record) => (
            <li key={record.label}>
              <b>{fmt.format(record.value)}</b>
              {record.label}
            </li>
          ))}
        </ul>
      </section>

      <section className="nd-section" aria-labelledby="languages-heading">
        <h2 id="languages-heading" className="nd-h2">
          Top languages
        </h2>
        {profile.topLanguages.length === 0 ? (
          <p className="pf-empty">No language data.</p>
        ) : (
          <Languages languages={profile.topLanguages} />
        )}
      </section>

      <section className="nd-section" aria-labelledby="repos-heading">
        <h2 id="repos-heading" className="nd-h2">
          Top repositories
        </h2>
        {profile.topRepos.length === 0 ? (
          <p className="pf-empty">No public repositories yet.</p>
        ) : (
          <RepoRows
            unit="star"
            repos={profile.topRepos.map((repo) => ({
              ...repo,
              count: repo.stars,
            }))}
          />
        )}
      </section>

      <ShareProfileSection
        username={login}
        streak={streak.current}
        profileUrl={profileUrl}
        isOwner={false}
        rank={null}
      />

      <p className="pf-foot">
        Built from public GitHub data and refreshed every few hours. Not
        affiliated with @{login}.
      </p>
    </main>
  );
}

const PADLOCK = [
  "....kkkkk....",
  "...kwwwwwk...",
  "..kwwkkkwwk..",
  "..kwk...kwk..",
  "..kwk...kwk..",
  "..kwk...kwk..",
  "kkkkkkkkkkkkk",
  "kyyyyyyyyyyhk",
  "kyyyykkkyyyhk",
  "kyyyykkkyyyhk",
  "kyyyyykyyyyhk",
  "kyyyyykyyyyhk",
  "kyyyyyyyyyyhk",
  "khhhhhhhhhhhk",
  "kkkkkkkkkkkkk",
];

function Padlock() {
  return (
    <svg viewBox="0 0 13 15" shapeRendering="crispEdges" aria-hidden="true">
      {frameToPaths(PADLOCK, {
        k: "#05070f",
        w: "#d9e0f2",
        y: "#ffbe2e",
        h: "#b87a00",
      }).map((path) => (
        <path key={path.color} d={path.d} fill={path.color} />
      ))}
    </svg>
  );
}
