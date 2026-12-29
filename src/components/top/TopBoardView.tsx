import Link from "@/components/Link";
import type { ReactNode } from "react";
import board from "@/components/leaderboard/board.module.css";
import city from "@/components/city/city.module.css";
import City from "@/components/city/City";
import Hero from "@/components/city/Hero";
import Towers from "@/components/city/Towers";
import type { TopDeveloper } from "@/lib/top-developers";
import { JsonLd, SITE_URL } from "@/lib/seo/json-ld";
import Breadcrumbs from "@/components/seo/Breadcrumbs";
import Boards, { type BoardLink } from "./Boards";
import css from "./top.module.css";

const fmt = new Intl.NumberFormat("en-US");

interface TopBoardViewProps {
  /** Which GitHub search the board comes from, for "How this list is made". */
  kind: "language" | "country";
  /** Short name for the breadcrumb, e.g. "Rust" or "India". */
  crumb: string;
  /** Page path, e.g. "/top/rust". */
  path: string;
  /** Visible h1 and the ItemList name. */
  title: string;
  intro: ReactNode;
  /** Pixel icon or flag shown beside the title. */
  icon?: ReactNode;
  developers: TopDeveloper[];
  others: {
    heading: string;
    links: BoardLink[];
  };
  footer?: ReactNode;
}

const avatar = (login: string) =>
  `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=96`;

/** A "top developers" list: language and country pages share it. */
export default function TopBoardView({
  kind,
  crumb,
  path,
  title,
  intro,
  icon,
  developers,
  others,
  footer,
}: TopBoardViewProps) {
  return (
    <>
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

      <Hero>
        <header>
          <Breadcrumbs
            listClass={board.trail}
            items={[
              { name: "Top developers", path: "/top" },
              { name: crumb, path },
            ]}
          />
          <div className={css.heading}>
            {icon}
            <h1 className={board.title}>{title}</h1>
          </div>
          <p className={board.intro}>{intro}</p>
        </header>
        {developers.length > 0 && (
          <City
            // Five to a tier, darkest first: these lists have no tiers.
            buildings={developers.map((dev, i) => [
              dev.login,
              +(dev.followers / (developers[0].followers || 1)).toFixed(3),
              Math.max(0, 5 - Math.floor(i / 5)),
            ])}
            label={`The ${developers.length} most followed as a city. The more followers, the taller the building and the closer to the middle.`}
            note={{
              title: `${developers.length} developers live here.`,
              text: "One building each. The more followers, the taller it is.",
            }}
          />
        )}
      </Hero>

      <div className={city.page}>
        {developers.length === 0 ? (
          <section className={`${board.message} ${css.section}`}>
            <h2 className={city.heading}>Nobody here yet</h2>
            <p>
              GitHub&apos;s search found no {crumb} developers with more than
              100 followers. The list refreshes daily.
            </p>
          </section>
        ) : (
          <>
            <Towers
              title="The top ten"
              caption="Most followers on GitHub"
              unit="followers"
              items={developers.slice(0, 10).map((dev) => ({
                key: dev.login,
                name: `@${dev.login}`,
                href: `/u/${dev.login.toLowerCase()}`,
                value: dev.followers,
              }))}
            />
            <ol className={`${board.list} ${city.rows} ${css.rest}`}>
              {developers.map((dev, i) => {
                const about =
                  [dev.name, dev.location].filter(Boolean).join(" · ") ||
                  dev.bio;
                return (
                  <li key={dev.login} className={board.row} data-action="">
                    <span className={board.place}>{i + 1}</span>
                    {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
                    <img
                      src={avatar(dev.login)}
                      alt=""
                      width={44}
                      height={44}
                      loading="lazy"
                      className={city.face}
                    />
                    <div className={board.who}>
                      <Link
                        href={`/u/${dev.login.toLowerCase()}`}
                        className={board.name}
                      >
                        @{dev.login}
                      </Link>
                      <p className={board.facts}>
                        <span className={board.lead}>
                          {fmt.format(dev.followers)} followers{about && " · "}
                        </span>
                        {about}
                      </p>
                    </div>
                    <div className={board.value}>
                      <b>{fmt.format(dev.followers)}</b>
                      <small>followers</small>
                    </div>
                    <Link
                      href={`/compare?vs=${encodeURIComponent(dev.login.toLowerCase())}`}
                      // Keep crawlers on profiles: every duel is two GitHub fetches.
                      rel="nofollow"
                      className={`${city.button} ${board.action}`}
                      aria-label={`Duel @${dev.login}`}
                    >
                      Duel
                    </Link>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        {/* What lib/top-developers.ts does, in words: people (and answer
          engines) ask how these lists are ranked and why someone is missing. */}
        <section aria-labelledby="method-heading" className={css.section}>
          <h2 id="method-heading" className={city.heading}>
            How this list is made
          </h2>
          <p>
            {kind === "language" ? (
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
            to see the streak, contributions and where they&apos;d rank on
            DevTrack.
          </p>
        </section>

        <Boards id="more-heading" {...others} />
        {footer && <p className={`${board.note} ${css.footer}`}>{footer}</p>}
      </div>
    </>
  );
}
