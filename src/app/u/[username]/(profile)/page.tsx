export const dynamic = "force-dynamic";
import ProfileThemeWrapper from "@/components/ProfileThemeWrapper";
import { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { getServerSession } from "@/lib/server-session";
import GitHubAchievements from "@/components/GitHubAchievements";
import ShareProfileSection from "@/components/ShareProfileSection";
import { authOptions } from "@/lib/auth";
import { getUserByGithubId } from "@/lib/supabase";
import {
  getProfileForPage,
  getPublicProfileForPage,
} from "@/lib/public-profile-cache";
import { getLeaderboardData } from "@/lib/leaderboard";
import {
  estimateGuestRank,
  isIndexableGuest,
  type GuestProfile,
  type GuestScoreEstimate,
  withoutRank,
} from "@/lib/guest-profile-model";
import GuestBand from "@/components/profile/GuestBand";
import GuestProfileView from "@/components/profile/GuestProfileView";
import ProfileNotice from "@/components/profile/ProfileNotice";
import { isGitHubBusyError } from "@/lib/github-busy";
import {
  getProgressForLogin,
  getScoreHistoryForLogin,
  type BadgeBoardPeriod,
} from "@/lib/gamification/queries";
import { getRankRow } from "@/lib/gamification/live-rank";
import { leaderboardMembership } from "@/lib/leaderboard-membership";
import RankWatcher from "@/components/gamification/RankWatcher";
import ScoreHistoryCard from "@/components/gamification/ScoreHistoryCard";
import Activity from "@/components/profile/Activity";
import Languages from "@/components/profile/Languages";
import { fillDays } from "@/components/profile/days";
import PlayerCard, { type PlayerStat } from "@/components/profile/PlayerCard";
import ProfileChips from "@/components/profile/ProfileChips";
import RankMovement from "@/components/profile/RankMovement";
import RepoRows from "@/components/profile/RepoRows";
import Spotlight from "@/components/profile/Spotlight";
import StreakBand from "@/components/profile/StreakBand";
import WeeklyGoals from "@/components/profile/WeeklyGoals";
import "@/components/profile/profile.css";
import HallOfFame from "@/components/profile/HallOfFame";
import { getHallOfFameForLogin } from "@/lib/gamification/hall-of-fame";
import { rankMovement } from "@/lib/gamification/ranking";
import { isStatPublic } from "@/lib/gamification/stat-visibility";
import { rankedCard } from "@/lib/gamification/card-facts";
import {
  CARD_STATS,
  formatCardSpec,
  isCardStatPublic,
  parseCardSpec,
  type CardSpec,
} from "@/lib/gamification/card-spec";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { JsonLd, breadcrumbJsonLd, profilePageJsonLd } from "@/lib/seo/json-ld";

/** Stands in for a profile section whose read failed. */
const READ_FAILED: unique symbol = Symbol("read failed");

function orReadFailed<T>(read: Promise<T>): Promise<T | typeof READ_FAILED> {
  return read.catch(() => READ_FAILED);
}

function isScoreHistoryPeriod(
  value: string | string[] | undefined
): value is BadgeBoardPeriod {
  return value === "week" || value === "month" || value === "all";
}

function getBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  );
}

async function getLoggedInGitHubUsername() {
  const session = await getServerSession(authOptions);

  if (typeof session?.githubLogin === "string" && session.githubLogin.trim()) {
    return session.githubLogin;
  }

  if (typeof session?.githubId === "string" && session.githubId.trim()) {
    const user = await getUserByGithubId(session.githubId);
    return user?.github_login ?? null;
  }

  return null;
}

function getProfileUrl(username: string) {
  return `${getBaseUrl()}/u/${username.toLowerCase()}`;
}

/**
 * The share card drawn by ../opengraph-image.tsx. Next only adds that file to
 * pages in its own folder: this page is in a route group below it, and its
 * openGraph replaces the parent's, image included. So it is named here.
 *
 * With ?card= it is the card the owner made in the share studio instead,
 * always in the shape link previews use.
 */
function shareImage(login: string, card: CardSpec | null = null) {
  const name = login.toLowerCase();
  return {
    url: card
      ? `/api/badge/card/${name}/${formatCardSpec({ ...card, size: "wide" })}`
      : `/u/${name}/opengraph-image`,
    ...SHARE_CARD_SIZE,
    alt: `${login}'s DevTrack card`,
  };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ card?: string | string[] }>;
}): Promise<Metadata> {
  const [{ username }, query] = await Promise.all([params, searchParams]);
  const canonicalPath = `/u/${username.toLowerCase()}`;

  let lookup: Awaited<ReturnType<typeof getProfileForPage>>;
  try {
    lookup = await getProfileForPage(username);
  } catch {
    // Upstream outage: keep the metadata neutral. A noindex here would drop a
    // real profile from search because GitHub had a bad minute.
    return { title: username };
  }

  if (!lookup) {
    return {
      title: "Profile not found",
      description: "This profile is not available or is private.",
      robots: { index: false, follow: false },
    };
  }

  if (lookup.kind === "guest") return guestMetadata(lookup.profile);

  const displayName = lookup.profile.username;
  // The tab title stays short; link previews get the longer one.
  const title = `${displayName}'s GitHub stats`;
  const shareTitle = `${displayName}'s GitHub stats, streak & rank`;
  const description = `${displayName}'s coding activity on DevTrack: contribution streak, commits, pull requests, top languages and global rank.`;
  const card = parseCardSpec(query.card);
  const image = shareImage(displayName, card);

  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      title: shareTitle,
      description,
      // Chat apps keep one preview per og:url, so a custom card needs its own.
      url: card ? `${canonicalPath}?card=${query.card}` : canonicalPath,
      siteName: "DevTrack",
      type: "profile",
      username: displayName,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: [image],
    },
  };
}

function guestMetadata(guest: GuestProfile): Metadata {
  const canonicalPath = `/u/${guest.login.toLowerCase()}`;
  const title = `${guest.login}'s GitHub stats`;
  const shareTitle = `${guest.login}'s GitHub stats, streak & rank`;
  const description = `${guest.login}'s GitHub activity: ${guest.yearContributions.toLocaleString("en-US")} contributions in the last year, a ${guest.streak.longest}-day best streak, top languages and where they'd rank on DevTrack.`;
  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    // Thin pages stay out of the index but still pass link equity on.
    robots: isIndexableGuest(guest)
      ? undefined
      : { index: false, follow: true },
    openGraph: {
      title: shareTitle,
      description,
      url: canonicalPath,
      siteName: "DevTrack",
      type: "profile",
      username: guest.login,
      images: [shareImage(guest.login)],
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: [shareImage(guest.login)],
    },
  };
}

async function guestEstimate(
  guest: GuestProfile
): Promise<GuestScoreEstimate | null> {
  try {
    const board = await getLeaderboardData(false, { period: "all" });
    if (!board) return null;
    // The rank stays out of the page: it unlocks on sign-up.
    return withoutRank(
      estimateGuestRank(guest, Object.values(board.leaders).flat())
    );
  } catch {
    return null;
  }
}

async function GuestProfilePage({ guest }: { guest: GuestProfile }) {
  const canonical = guest.login.toLowerCase();
  const [estimate, viewerLogin] = await Promise.all([
    guestEstimate(guest),
    getLoggedInGitHubUsername(),
  ]);
  const indexable = isIndexableGuest(guest);

  return (
    <ProfileThemeWrapper>
      {indexable && (
        <JsonLd
          data={[
            profilePageJsonLd({
              username: guest.login,
              bio: guest.bio,
              memberSince: null,
              topLanguages: guest.topLanguages,
            }),
            breadcrumbJsonLd([
              { name: "DevTrack", path: "/" },
              { name: "Leaderboard", path: "/leaderboard" },
              { name: guest.login, path: `/u/${canonical}` },
            ]),
          ]}
        />
      )}
      <GuestProfileView
        profile={guest}
        estimate={estimate}
        profileUrl={getProfileUrl(canonical)}
        viewerLogin={
          viewerLogin && viewerLogin.toLowerCase() !== canonical
            ? viewerLogin
            : null
        }
      />
    </ProfileThemeWrapper>
  );
}

export default async function PublicProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ scorePeriod?: string | string[] }>;
}) {
  const [{ username }, query] = await Promise.all([params, searchParams]);
  const scorePeriod = isScoreHistoryPeriod(query.scorePeriod)
    ? query.scorePeriod
    : "all";
  let lookup: Awaited<ReturnType<typeof getProfileForPage>>;
  try {
    lookup = await getProfileForPage(username);
  } catch (error) {
    if (!isGitHubBusyError(error)) throw error;
    return (
      <ProfileThemeWrapper>
        <ProfileNotice
          busy
          title="GitHub needs a breather"
          actions={
            <>
              <Link
                href={`/u/${encodeURIComponent(username)}`}
                prefetch={false}
                className="nd-btn"
              >
                Try again
              </Link>
              <Link href="/leaderboard" className="nd-btn nd-btn-alt">
                Leaderboard
              </Link>
            </>
          }
        >
          <p>
            GitHub limits how often we can ask, and we hit that limit loading @
            {username}&apos;s profile. It resets within a minute or two.
          </p>
        </ProfileNotice>
      </ProfileThemeWrapper>
    );
  }
  if (!lookup) notFound();

  if (lookup.kind === "guest") {
    const canonical = lookup.profile.login.toLowerCase();
    if (username !== canonical) permanentRedirect(`/u/${canonical}`);
    return <GuestProfilePage guest={lookup.profile} />;
  }

  const [
    profile,
    loggedInUsername,
    progressRead,
    globalRank,
    scoreHistoryRead,
    hallOfFame,
  ] = await Promise.all([
    getPublicProfileForPage(username),
    getLoggedInGitHubUsername(),
    // Decoration: a database hiccup hides these sections, never the profile.
    // The loaders throw instead of returning null, so the hiccup isn't cached,
    // and the busy marker below keeps the CDN from holding it for six hours.
    orReadFailed(getProgressForLogin(username)),
    getRankRow(username, "all"),
    orReadFailed(getScoreHistoryForLogin(username, scorePeriod)),
    getHallOfFameForLogin(username).catch(() => null),
  ]);
  const progress = progressRead === READ_FAILED ? null : progressRead;
  const scoreHistory =
    scoreHistoryRead === READ_FAILED ? null : scoreHistoryRead;
  const sectionsFailed =
    progressRead === READ_FAILED || scoreHistoryRead === READ_FAILED;
  const profileUrl = getProfileUrl(username);

  if (!profile) notFound();

  const canonicalUsername = profile.username.toLowerCase();
  if (username !== canonicalUsername) {
    permanentRedirect(`/u/${canonicalUsername}`);
  }

  const isOwner =
    loggedInUsername?.toLowerCase() === profile.username.toLowerCase();
  // The owner's first visit can come before their rank is counted.
  const membership =
    isOwner && !globalRank
      ? await leaderboardMembership({ login: profile.username })
      : "out";
  const showCompareButton =
    loggedInUsername !== null &&
    loggedInUsername.toLowerCase() !== profile.username.toLowerCase();
  const compareHref = showCompareButton
    ? `/compare/${encodeURIComponent(loggedInUsername)}-vs-${encodeURIComponent(profile.username)}`
    : null;

  const widgets = profile.publicWidgets ?? ["streak", "contributions"];
  const showStreak = widgets.includes("streak");
  const showContributions = widgets.includes("contributions");
  const showLanguages = widgets.includes("languages");
  const showPRs = widgets.includes("prs");
  // XP is mostly commits: with the public PR count it gives away the total.
  const showLevel = isStatPublic("level", widgets);

  const memberSinceFormatted = profile.memberSince
    ? new Date(profile.memberSince).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : null;

  const days = showContributions
    ? fillDays(profile.contributions.data ?? {}, profile.contributions.days)
    : [];
  const tier = progress?.tier ?? globalRank?.tier ?? null;
  // Only the owner gets the share studio. Hidden numbers stay out of it too:
  // a card is public whoever makes it.
  const studio = isOwner
    ? {
        card: globalRank
          ? rankedCard(canonicalUsername, globalRank, widgets, hallOfFame)
          : { state: "unranked" as const, login: canonicalUsername },
        hidden: CARD_STATS.filter((stat) => !isCardStatPublic(stat, widgets)),
      }
    : null;

  // The hero's three giant numbers, best first; hidden widgets never show.
  const statCandidates: Array<PlayerStat | false> = [
    {
      label: "Global rank",
      value: globalRank ? `#${globalRank.rank.toLocaleString("en-US")}` : "–",
      note: globalRank ? (
        <RankMovement
          movement={rankMovement(
            globalRank.rank,
            globalRank.previousRank ?? undefined,
            globalRank.hasPrevious
          )}
        />
      ) : membership === "new" ? (
        "Counting it now"
      ) : (
        "Not ranked yet"
      ),
    },
    globalRank !== null && {
      label: "Score",
      value: Math.round(globalRank.scoreV2),
    },
    showStreak && { label: "Day streak", value: profile.streak.current },
    showContributions && {
      label: "Commits, 30 days",
      value: profile.contributions.total.toLocaleString("en-US"),
    },
    showPRs && {
      label: "Pull requests",
      value: profile.pullRequests.toLocaleString("en-US"),
    },
  ];
  const stats = statCandidates
    .filter((stat): stat is PlayerStat => Boolean(stat))
    .slice(0, 3);

  return (
    <ProfileThemeWrapper>
      <JsonLd
        data={[
          profilePageJsonLd({
            username: profile.username,
            bio: profile.bio,
            memberSince: profile.memberSince,
            topLanguages: showLanguages ? (profile.topLanguages ?? []) : [],
          }),
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "Leaderboard", path: "/leaderboard" },
            { name: profile.username, path: `/u/${canonicalUsername}` },
          ]),
        ]}
      />
      <main className="nd-frame pf" data-tier={tier ?? "none"}>
        {sectionsFailed && (
          // data-github-busy: the page cache keeps a profile missing its
          // Level or score history for two minutes instead of six hours.
          <span data-github-busy="" hidden />
        )}
        <PlayerCard
          login={profile.username}
          status={isOwner ? "This is you" : "DevTrack member"}
          bio={profile.bio}
          tier={tier}
          xp={showLevel ? (progress?.xp ?? null) : null}
          stats={stats}
          days={days}
          unit="commit"
          chips={
            <ProfileChips
              login={profile.username}
              gists={profile.publicGists}
              hasSponsorsListing={profile.hasSponsorsListing}
              facts={[
                memberSinceFormatted && `Member since ${memberSinceFormatted}`,
                profile.isSponsor && "DevTrack sponsor",
              ]}
            />
          }
          actions={
            <>
              {isOwner ? (
                <a href="#share" className="nd-btn">
                  Share your card
                </a>
              ) : (
                <Link
                  href={
                    compareHref ??
                    `/compare?vs=${encodeURIComponent(canonicalUsername)}`
                  }
                  rel={compareHref ? undefined : "nofollow"}
                  className="nd-btn"
                >
                  Challenge to a duel
                </Link>
              )}
              {isOwner ? (
                <Link href="/dashboard" className="nd-btn nd-btn-alt">
                  Dashboard
                </Link>
              ) : (
                <a href="#share" className="nd-btn nd-btn-alt">
                  Share
                </a>
              )}
              <Link
                href="/leaderboard"
                className="nd-btn nd-btn-alt pf-line-gold"
              >
                Leaderboard
              </Link>
            </>
          }
        />

        {loggedInUsername === null && <GuestBand />}
        {membership !== "out" && (
          <section aria-label="Your rank" className="rank-watch-band nd-bleed">
            <RankWatcher
              board="all"
              start={membership === "new" ? "counting" : "late"}
            />
          </section>
        )}

        {hallOfFame && (
          <HallOfFame
            data={hallOfFame}
            isOwner={isOwner}
            showOpenSource={widgets.includes("opensource")}
          />
        )}

        {showStreak && (
          <StreakBand
            current={profile.streak.current}
            others={[
              { label: "Longest", value: String(profile.streak.longest) },
              {
                label: "Active days, 1 year",
                value: String(profile.streak.totalActiveDays),
              },
              {
                label: "Last active",
                value: profile.streak.lastCommitDate
                  ? new Date(profile.streak.lastCommitDate).toLocaleDateString(
                      "en-US",
                      { month: "short", day: "numeric" }
                    )
                  : "–",
              },
            ]}
            warning={
              profile.streak.complete === false
                ? (profile.streak.partialReason ??
                  "Streak history is incomplete.")
                : null
            }
          />
        )}

        {(showContributions || showPRs) && (
          <Activity
            days={days}
            commits={showContributions ? profile.contributions.total : null}
            pullRequests={showPRs ? profile.pullRequests : null}
          />
        )}

        {scoreHistory !== null && (
          <ScoreHistoryCard
            login={profile.username}
            period={scorePeriod}
            points={scoreHistory}
          />
        )}

        {showLanguages && profile.topLanguages.length > 0 && (
          <section className="nd-section" aria-labelledby="languages-heading">
            <h2 id="languages-heading" className="nd-h2">
              Top languages
            </h2>
            <Languages languages={profile.topLanguages} />
          </section>
        )}

        {profile.spotlightRepos?.length ? (
          <Spotlight repos={profile.spotlightRepos} />
        ) : null}

        <section className="nd-section" aria-labelledby="repos-heading">
          <h2 id="repos-heading" className="nd-h2">
            Top repositories
          </h2>
          {profile.repos.length === 0 ? (
            <p className="pf-empty">No repository data available.</p>
          ) : (
            <RepoRows
              unit="commit"
              repos={profile.repos.map((repo) => ({
                name: repo.name.split("/")[1] ?? repo.name,
                owner: repo.name.split("/")[0],
                url: repo.url,
                count: repo.commits,
              }))}
            />
          )}
        </section>

        {profile.weeklyGoalProgress && (
          <WeeklyGoals progress={profile.weeklyGoalProgress} />
        )}

        <GitHubAchievements
          achievements={profile.achievements}
          error={profile.achievementsError}
        />

        <ShareProfileSection
          username={profile.username}
          streak={showStreak ? profile.streak.current : 0}
          profileUrl={profileUrl}
          isOwner={isOwner}
          studio={studio}
          rank={
            globalRank
              ? {
                  rank: globalRank.rank,
                  total: globalRank.total,
                  tier: globalRank.tier,
                  level: showLevel ? globalRank.level : null,
                }
              : null
          }
        />

        <p className="pf-foot">
          <Link href="/" className="nd-link">
            Powered by DevTrack
          </Link>
        </p>
      </main>
    </ProfileThemeWrapper>
  );
}
