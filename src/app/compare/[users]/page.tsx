import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import arena from "@/components/compare/arena/arena.module.css";
import DuelStage from "@/components/compare/duel/DuelStage";
import NewDuel from "@/components/compare/duel/NewDuel";
import css from "@/components/compare/duel/duel.module.css";
import { isValidGitHubUsername } from "@/lib/validate-github-username";
import { duelPath, duelShareText, parseDuelSlug, scoreDuel } from "@/lib/duel";
import { getDuelFighter } from "@/lib/duel-data";
import { isGitHubBusyError } from "@/lib/github-busy";
import { pageOpenGraph } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";

function parse(slug: string) {
  return parseDuelSlug(slug, isValidGitHubUsername);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ users: string }>;
}): Promise<Metadata> {
  const { users } = await params;
  const parsed = parse(users);
  if (!parsed) {
    return {
      title: "Compare developers",
      robots: { index: false, follow: true },
    };
  }
  const [left, right] = parsed;
  const title = `${left} vs ${right}: GitHub stats duel`;
  const description = `Who wins? ${left} and ${right} go head to head on streaks, contributions, pull requests and reviews on DevTrack.`;
  return {
    title,
    description,
    // Every pair is its own URL; indexing them would flood search with
    // near-duplicates. They exist to be shared, and still pass link equity.
    robots: { index: false, follow: true },
    alternates: { canonical: duelPath(left, right) },
    // The segment's opengraph-image draws the duel card.
    openGraph: pageOpenGraph(
      { title, description, url: duelPath(left, right) },
      { image: false }
    ),
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function DuelPage({
  params,
}: {
  params: Promise<{ users: string }>;
}) {
  const { users } = await params;
  const parsed = parse(users);
  if (!parsed) notFound();

  const canonical = duelPath(parsed[0], parsed[1]);
  if (`/compare/${users}` !== canonical) permanentRedirect(canonical);

  let fighters: Awaited<ReturnType<typeof getDuelFighter>>[];
  try {
    fighters = await Promise.all(parsed.map(getDuelFighter));
  } catch (error) {
    if (!isGitHubBusyError(error)) throw error;
    return <GitHubBusy retryHref={canonical} />;
  }
  const [left, right] = fighters;
  if (!left || !right) {
    return (
      <DuelUnavailable
        missing={[!left && parsed[0], !right && parsed[1]].filter(
          (x): x is string => Boolean(x)
        )}
      />
    );
  }

  const result = scoreDuel(left, right);
  const estimated = [left, right].filter((f) => f.rank && f.rankEstimated);

  return (
    <div className={arena.arena}>
      <h1 className="sr-only">
        @{left.login} vs @{right.login}
      </h1>
      <DuelStage
        // A new pair starts from the first round.
        key={canonical}
        left={left}
        right={right}
        result={result}
        url={`${BASE_URL}${canonical}`}
        shareText={duelShareText(left, right, result)}
      />

      <div className={arena.more}>
        <section aria-labelledby="next-heading">
          <h2 id="next-heading">Who&apos;s next?</h2>
          <NewDuel left={left.login} />
        </section>
        <section aria-labelledby="counted-heading">
          <h2 id="counted-heading">What was counted</h2>
          <div className={css.counted}>
            <p>
              Whoever has more takes the round, and most rounds win the duel.
              Both sides come from public GitHub activity, measured the same
              way. A stat that a DevTrack member hides on their profile is no
              contest.
            </p>
            {estimated.length > 0 && (
              <p>
                {estimated.map((f) => f.login).join(" and ")}{" "}
                {estimated.length === 1 ? "isn't" : "aren't"} on the board, so
                the rank is where they would be.
              </p>
            )}
            <p>
              <Link href="/compare">See everyone on the pyramid</Link>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function DuelUnavailable({ missing }: { missing: string[] }) {
  return (
    <div className={arena.arena}>
      <div className={css.message}>
        <div className={css.ring} data-out="" aria-hidden="true" />
        <h1>No contest</h1>
        <p>
          {missing.map((m) => `@${m}`).join(" and ")}{" "}
          {missing.length === 1 ? "isn't" : "aren't"} on GitHub, or made their
          DevTrack profile private. Check the spelling, or pick somebody else.
        </p>
        <NewDuel />
      </div>
    </div>
  );
}

/** GitHub is rate-limiting us; the next try usually works. */
function GitHubBusy({ retryHref }: { retryHref: string }) {
  return (
    // data-github-busy tells the page cache to keep this only briefly.
    <div className={arena.arena} data-github-busy="">
      <div className={css.message}>
        <div className={css.ring} aria-hidden="true" />
        <h1>GitHub needs a breather</h1>
        <p>
          We hit GitHub&apos;s rate limit while loading this duel. It resets
          within a minute or two.
        </p>
        <div className={css.share}>
          <Link href={retryHref} prefetch={false}>
            Try again
          </Link>
        </div>
      </div>
    </div>
  );
}
