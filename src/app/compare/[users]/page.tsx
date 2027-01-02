import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import DuelRounds from "@/components/compare/DuelRounds";
import Fighter from "@/components/compare/Fighter";
import FitText from "@/components/compare/FitText";
import RematchForm from "@/components/compare/RematchForm";
import TowersStage from "@/components/compare/TowersStage";
import { nextDuel } from "@/components/compare/nextDuel";
import CopyLinkButton from "@/components/CopyLinkButton";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { signInHref } from "@/lib/sign-in-href";
import { isValidGitHubUsername } from "@/lib/validate-github-username";
import { duelPath, duelShareText, parseDuelSlug, scoreDuel } from "@/lib/duel";
import { getDuelFighter } from "@/lib/duel-data";
import { shareUrl } from "@/lib/gamification/share-text";
import { isGitHubBusyError } from "@/lib/github-busy";
import { pageOpenGraph } from "@/lib/seo/metadata";
import "@/components/compare/compare.css";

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
    return <DuelBusy retryHref={canonical} />;
  }
  const [left, right] = fighters;
  if (!left || !right) {
    return (
      <DuelUnavailable
        left={left ? parsed[0] : null}
        right={right ? parsed[1] : null}
        missing={parsed.filter((_, i) => !fighters[i])}
      />
    );
  }

  // Guests see who won and the first rounds; signing in opens the rest. The
  // CDN copy is only ever the guest's (see lib/public-page-cache.ts).
  const session = await getServerSession(authOptions);
  const result = scoreDuel(left, right);
  const url = `${BASE_URL}${canonical}`;
  const shareText = duelShareText(left, right, result);
  const xHref = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl(url, "x", "duel"))}`;
  const whatsAppHref = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl(url, "whatsapp", "duel")}`)}`;
  const winner = result.winner
    ? result.winner === "left"
      ? left
      : right
    : null;
  const next = nextDuel({
    left: left.login,
    right: right.login,
    winner: result.winner,
    viewer: session?.githubLogin ?? null,
  });

  return (
    <>
      <header className="nd-hero cmp-hero">
        <h1 className="sr-only">
          @{left.login} vs @{right.login}
        </h1>
        <section aria-label="Fighters" className="cmp-fighters">
          <Fighter fighter={left} side="left" wins={result.wins.left} />
          <Fighter fighter={right} side="right" wins={result.wins.right} />
        </section>

        <section
          aria-label="Result"
          className="cmp-result"
          data-side={result.winner ?? undefined}
        >
          <p className="cmp-verdict">
            {winner ? (
              <>
                <span
                  className="cmp-verdict__name"
                  style={
                    {
                      "--len": Math.min(winner.login.length + 1, 20),
                    } as CSSProperties
                  }
                >
                  @{winner.login}
                </span>{" "}
                <span>wins</span>
              </>
            ) : (
              "Draw"
            )}
            {result.flawless && " "}
            {result.flawless && (
              <span className="cmp-verdict__extra">Flawless victory</span>
            )}
          </p>
        </section>

        <TowersStage
          fight={{
            names: { left: left.login, right: right.login },
            rounds: result.rounds.map((round) => round.winner),
            winner: result.winner,
          }}
        />

        <div className="cmp-actions">
          <a
            href={xHref}
            target="_blank"
            rel="noopener noreferrer"
            className="nd-btn"
          >
            Post on X
          </a>
          <a
            href={whatsAppHref}
            target="_blank"
            rel="noopener noreferrer"
            className="nd-btn nd-btn-alt cmp-whatsapp"
          >
            WhatsApp
          </a>
          <CopyLinkButton
            url={shareUrl(url, "copy", "duel")}
            className="nd-btn nd-btn-alt"
          />
          <a href="#rematch" className="nd-btn nd-btn-alt cmp-rematch">
            {next.link}
          </a>
          <Link href="/compare" className="nd-btn nd-btn-alt cmp-other">
            Duel someone else
          </Link>
        </div>
      </header>

      <section aria-labelledby="rounds-heading" className="nd-section">
        <h2 id="rounds-heading" className="nd-h2">
          Round by round
        </h2>
        <DuelRounds
          rounds={result.rounds}
          leftLogin={left.login}
          rightLogin={right.login}
          signInHref={
            session ? undefined : signInHref(`${canonical}#rounds-heading`)
          }
        />
        {(left.topLanguage || right.topLanguage) && (
          <p className="cmp-round cmp-languages nd-bleed">
            <span className="cmp-round__side" data-side="left">
              <FitText>{left.topLanguage ?? "—"}</FitText>
            </span>
            <span className="cmp-round__label">Main language</span>
            <span className="cmp-round__side" data-side="right">
              <FitText>{right.topLanguage ?? "—"}</FitText>
            </span>
          </p>
        )}
      </section>

      <section
        id="rematch"
        aria-labelledby="rematch-heading"
        className="nd-section cmp-next"
      >
        <h2 id="rematch-heading" className="nd-h1">
          {next.title}
        </h2>
        <RematchForm
          defaultLeft={next.defaultLeft}
          defaultRight={next.defaultRight}
          submitLabel={next.submitLabel}
        />
      </section>
    </>
  );
}

function DuelUnavailable({
  left,
  right,
  missing,
}: {
  left: string | null;
  right: string | null;
  missing: string[];
}) {
  return (
    <header className="nd-hero cmp-hero">
      <TowersStage />
      <h1>No contest</h1>
      <p className="cmp-hero__text">
        <b>{missing.map((m) => `@${m}`).join(" and ")}</b>{" "}
        {missing.length === 1 ? "isn't" : "aren't"} on GitHub, or made their
        DevTrack profile private.
      </p>
      <RematchForm defaultLeft={left ?? ""} defaultRight={right ?? ""} />
    </header>
  );
}

/** GitHub is rate-limiting us; the next try usually works. */
function DuelBusy({ retryHref }: { retryHref: string }) {
  return (
    // data-github-busy tells the page cache to keep this only briefly.
    <header data-github-busy="" className="nd-hero cmp-hero">
      <TowersStage />
      <h1>GitHub needs a breather</h1>
      <p className="cmp-hero__text">
        We hit GitHub&apos;s rate limit while loading this duel. It resets
        within a minute or two.
      </p>
      <div className="cmp-actions">
        <Link href={retryHref} prefetch={false} className="nd-btn">
          Try again
        </Link>
        <Link href="/leaderboard" className="nd-btn nd-btn-alt">
          Leaderboard
        </Link>
      </div>
    </header>
  );
}
