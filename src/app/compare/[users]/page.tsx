import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import arena from "@/components/compare/arena/arena.module.css";
import css from "@/components/compare/arena/duel.module.css";
import DuelRounds from "@/components/compare/arena/DuelRounds";
import CopyDuelLink from "@/components/compare/arena/CopyDuelLink";
import Rematch from "@/components/compare/arena/Rematch";
import { BANDS } from "@/components/compare/arena/fighters";
import { isValidGitHubUsername } from "@/lib/validate-github-username";
import {
  duelPath,
  duelShareText,
  parseDuelSlug,
  scoreDuel,
  type DuelFighter,
  type Side,
} from "@/lib/duel";
import { getDuelFighter } from "@/lib/duel-data";
import GitHubBusy from "@/components/GitHubBusy";
import { isGitHubBusyError } from "@/lib/github-busy";
import { pageOpenGraph } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";
const SIDE_COLOR: Record<Side, string> = {
  left: "var(--p1)",
  right: "var(--p2)",
};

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
    return <GitHubBusy retryHref={canonical} what="this duel" />;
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
  const url = `${BASE_URL}${canonical}`;
  const shareText = duelShareText(left, right, result);
  const xHref = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(`${url}?utm_source=x&utm_medium=social&utm_campaign=duel`)}`;
  const winner = result.winner
    ? result.winner === "left"
      ? left
      : right
    : null;
  const contested = result.rounds.filter((r) => r.winner !== null).length;

  return (
    <div className={arena.arena}>
      <div className={css.page}>
        <Link href="/compare" className={css.back}>
          <span aria-hidden="true">←</span> All duels
        </Link>
        <h1 className="sr-only">
          @{left.login} vs @{right.login}
        </h1>

        <section aria-label="Fighters" className={css.stage}>
          <Fighter fighter={left} side="left" />
          <span aria-hidden="true" className={css.vs}>
            vs
          </span>
          <Fighter fighter={right} side="right" />
        </section>

        <section
          aria-label="Result"
          className={css.verdict}
          style={
            result.winner
              ? ({ "--won": SIDE_COLOR[result.winner] } as CSSProperties)
              : undefined
          }
        >
          <p className={css.kicker}>
            {result.flawless
              ? "Flawless victory"
              : winner
                ? "Winner"
                : "It's a draw"}
          </p>
          <p className={css.headline}>
            {winner ? (
              <>
                <span>@{winner.login}</span> wins
              </>
            ) : (
              "Nobody wins"
            )}
          </p>
          <p className={css.tally}>
            <span data-side="left">{result.wins.left}</span>
            <i>–</i>
            <span data-side="right">{result.wins.right}</span>
          </p>
          <p>
            Rounds won, of {contested} contested · from public GitHub activity
          </p>
        </section>

        <section aria-labelledby="rounds-heading" className={css.section}>
          <h2 id="rounds-heading">Round by round</h2>
          <DuelRounds
            rounds={result.rounds}
            leftLogin={left.login}
            rightLogin={right.login}
          />
          <p className={css.language}>
            Main language: <b>{left.topLanguage ?? "—"}</b> vs{" "}
            <b>{right.topLanguage ?? "—"}</b>
          </p>
        </section>

        <div className={`${css.section} ${css.end}`}>
          <section aria-labelledby="share-heading">
            <h2 id="share-heading">Call it out</h2>
            <p>{shareText}</p>
            <div className={css.buttons}>
              <a
                href={xHref}
                target="_blank"
                rel="noopener noreferrer"
                className={css.button}
                data-main=""
              >
                Post on X
              </a>
              <CopyDuelLink url={url} />
            </div>
          </section>
          <section aria-labelledby="rematch-heading">
            <h2 id="rematch-heading">Rematch</h2>
            <p>Keep a player and pick a new rival.</p>
            <Rematch left={left.login} />
          </section>
        </div>
      </div>
    </div>
  );
}

function Fighter({ fighter, side }: { fighter: DuelFighter; side: Side }) {
  const band = BANDS.find((b) => b.key === fighter.tier);
  const rank =
    fighter.rank === null
      ? fighter.member && fighter.tier === null
        ? "Not on the board"
        : "Unranked"
      : `${fighter.rankEstimated ? "about " : ""}#${fighter.rank} on the board`;
  return (
    <div
      className={css.fighter}
      data-side={side}
      style={
        {
          "--side": SIDE_COLOR[side],
          "--tier": band?.color,
        } as CSSProperties
      }
    >
      <i
        className={css.portrait}
        style={{
          backgroundImage: `url("https://avatars.githubusercontent.com/${encodeURIComponent(fighter.login)}?s=240")`,
        }}
      />
      <div className={css.who}>
        <small>Player {side === "right" ? 2 : 1}</small>
        <Link href={`/u/${fighter.login.toLowerCase()}`} className={css.name}>
          {fighter.login}
        </Link>
        <p className={css.facts}>
          {band && <span className={css.tier}>{band.name}</span>}
          <span>Level {fighter.level}</span>
          <span>{rank}</span>
        </p>
      </div>
    </div>
  );
}

function DuelUnavailable({ missing }: { missing: string[] }) {
  return (
    <div className={arena.arena}>
      <div className={`${css.page} ${css.empty}`}>
        <p className={css.kicker}>Player not found</p>
        <h1>No contest</h1>
        <p>
          {missing.map((m) => `@${m}`).join(" and ")}{" "}
          {missing.length === 1 ? "isn't" : "aren't"} on GitHub, or made their
          DevTrack profile private.
        </p>
        <Rematch label="Fight" />
      </div>
    </div>
  );
}
