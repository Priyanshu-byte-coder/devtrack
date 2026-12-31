import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import Breadcrumbs from "@/components/seo/Breadcrumbs";
import MonumentStage from "@/components/top/MonumentStage";
import YouRow from "@/components/top/YouRow";
import { flagColors } from "@/components/top/flags";
import { LANGUAGE_LOOKS } from "@/components/top/glyphs";
import { JsonLd, SITE_URL } from "@/lib/seo/json-ld";
import type {
  TopCountry,
  TopDeveloper,
  TopLanguage,
} from "@/lib/top-developers";
import "./top.css";

const fmt = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Which GitHub search the list comes from. */
export type BoardId =
  | { kind: "language"; slug: TopLanguage["slug"] }
  | { kind: "country"; slug: TopCountry["slug"] };

interface TopBoardViewProps {
  board: BoardId;
  /** Short name for the breadcrumb, e.g. "Rust" or "India". */
  crumb: string;
  /** Page path, e.g. "/top/rust". */
  path: string;
  /** Visible h1 and the ItemList name. */
  title: string;
  intro: ReactNode;
  developers: TopDeveloper[];
  others: { heading: string; wall: ReactNode };
  footer: ReactNode;
}

const avatar = (login: string, size: number) =>
  `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=${size}`;
const duelHref = (login: string) =>
  `/compare?vs=${encodeURIComponent(login.toLowerCase())}`;

/** A "top developers" list: language and country pages share it. */
export default function TopBoardView({
  board,
  crumb,
  path,
  title,
  intro,
  developers,
  others,
  footer,
}: TopBoardViewProps) {
  // A country's rows run through its flag's colours.
  const colors =
    board.kind === "language"
      ? [LANGUAGE_LOOKS[board.slug].color]
      : flagColors(board.slug);
  const [first] = developers;
  const row = (dev: TopDeveloper, i: number) => (
    <li
      key={dev.login}
      className="tp-dev"
      data-top={i < 3 ? i + 1 : undefined}
      style={
        {
          "--c": colors[i % colors.length],
          "--len": dev.login.length + 1,
          "--share": dev.followers / first.followers,
        } as CSSProperties
      }
    >
      <span className="tp-dev__rank">{i + 1}</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
      <img
        src={avatar(dev.login, i < 3 ? 240 : 120)}
        alt=""
        width={60}
        height={60}
        loading="lazy"
      />
      <div className="tp-dev__who">
        <Link href={`/u/${dev.login.toLowerCase()}`}>@{dev.login}</Link>
        <p>{[dev.name, dev.location].filter(Boolean).join(" · ") || dev.bio}</p>
      </div>
      <p className="tp-dev__fans">
        <b>{fmt.format(dev.followers)}</b> followers
      </p>
      <Link
        href={duelHref(dev.login)}
        // Keep crawlers on profiles: every duel is two GitHub fetches.
        rel="nofollow"
        className="nd-line nd-chip tp-duel"
        aria-label={`Duel @${dev.login}`}
      >
        Duel
      </Link>
    </li>
  );

  return (
    <div style={{ "--c": colors[0] } as CSSProperties}>
      {developers.length > 0 && (
        <JsonLd
          data={[
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              name: `${title} on GitHub`,
              itemListElement: developers.map((d, i) => ({
                "@type": "ListItem",
                position: i + 1,
                url: `${SITE_URL}/u/${d.login.toLowerCase()}`,
                name: d.name ?? d.login,
              })),
            },
          ]}
        />
      )}

      <PageHero
        title={title}
        className="tp-hero"
        stage={
          <MonumentStage
            data={{
              ...board,
              players: developers.slice(0, 9).map((dev, i) => ({
                username: dev.login,
                rank: i + 1,
                tier: null,
                avatarUrl: avatar(dev.login, 72),
                value: short.format(dev.followers),
              })),
            }}
          />
        }
      >
        <Breadcrumbs
          items={[
            { name: "Most followed", path: "/top" },
            { name: crumb, path },
          ]}
        />
        <p className="nd-note">
          Sorted by GitHub followers. For rankings by activity, see the{" "}
          <Link href="/leaderboard" className="nd-link">
            Leaderboard
          </Link>
          .
        </p>
        {first && (
          <div className="nd-row tp-hero__go">
            <a href="#list" className="nd-btn">
              See all {developers.length}
            </a>
            <Link
              href={duelHref(first.login)}
              rel="nofollow"
              className="nd-btn nd-btn-alt"
            >
              Duel the #1
            </Link>
          </div>
        )}
      </PageHero>

      <ol id="list" className="tp-list">
        {developers.slice(0, 3).map(row)}
      </ol>
      <YouRow />
      {developers.length > 3 && (
        <ol start={4} className="tp-list">
          {developers.slice(3).map((dev, i) => row(dev, i + 3))}
        </ol>
      )}

      {/* What lib/top-developers.ts does, in words: people (and answer
          engines) ask how these lists are ranked and why someone is missing. */}
      <section aria-labelledby="method-heading" className="nd-section tp-about">
        <p className="tp-about__lead">{intro}</p>
        <div>
          <h2 id="method-heading" className="nd-h2">
            How this list is made
          </h2>
          <p>
            {board.kind === "language" ? (
              <>
                It comes from GitHub&apos;s own user search for {crumb}: people
                whose repositories GitHub matches to {crumb}.
              </>
            ) : (
              <>
                It comes from GitHub&apos;s own user search: people who put{" "}
                {crumb} in the location on their GitHub profile, so anyone who
                leaves it blank or writes only a city isn&apos;t matched.
              </>
            )}{" "}
            Only accounts with more than 100 followers count, organisations are
            left out, and up to 30 of the most followed are shown. The list
            refreshes daily. Followers measure reach, not skill: open a profile
            to see the streak, contributions and tier.
          </p>
        </div>
      </section>

      <section aria-labelledby="more-heading">
        <h2 id="more-heading" className="nd-h2 mb-6">
          {others.heading}
        </h2>
        {others.wall}
        <p className="tp-end">{footer}</p>
      </section>
    </div>
  );
}
