import Link from "@/components/Link";
import type { ReactNode } from "react";
import { Reveal } from "@/components/motion/Reveal";
import { stagger } from "@/lib/motion";
import type { TopDeveloper } from "@/lib/top-developers";
import { JsonLd, SITE_URL } from "@/lib/seo/json-ld";
import Breadcrumbs from "@/components/seo/Breadcrumbs";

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
  /** Whether rows are coming from the local deterministic demo fixture. */
  isDemo?: boolean;
  others: {
    heading: string;
    links: Array<{ href: string; label: string; icon?: ReactNode }>;
  };
  footer?: ReactNode;
}

/** A "top developers" list: language and country pages share it. */
export default function TopBoardView({
  kind,
  crumb,
  path,
  title,
  intro,
  icon,
  developers,
  isDemo = false,
  others,
  footer,
}: TopBoardViewProps) {
  return (
    <div className="pb-10">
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

      <Breadcrumbs
        items={[
          { name: "Top developers", path: "/top" },
          { name: crumb, path },
        ]}
      />
      <div className="mt-2 flex items-center gap-4">
        {icon && <span className="shrink-0">{icon}</span>}
        <h1 className="font-pixel text-[clamp(1.8rem,4.5vw,3rem)] uppercase leading-none text-[var(--foreground)]">
          {title}
        </h1>
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
        {intro}
      </p>
      {isDemo && (
        <p
          role="note"
          className="mt-3 border-2 border-[var(--accent)]/40 bg-[var(--card)] px-3 py-2 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--accent)]"
        >
          Sample data · demo mode. Usernames and follower counts are
          placeholders, not live GitHub rankings.
        </p>
      )}

      <ol className="px-frame mt-8 divide-y-2 divide-dashed divide-[var(--border)] bg-[var(--card)]">
        {developers.map((dev, i) => (
          <Reveal
            as="li"
            key={dev.login}
            y={8}
            amount={0}
            delay={i < 12 ? i * stagger.tight : 0}
            className="relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--control)]"
          >
            <span className="w-8 shrink-0 font-pixel text-sm tabular-nums text-[var(--muted-foreground)]">
              {String(i + 1).padStart(2, "0")}
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
            <img
              src={`https://avatars.githubusercontent.com/${encodeURIComponent(dev.login)}?s=72`}
              alt=""
              width={36}
              height={36}
              loading="lazy"
              className="h-9 w-9 shrink-0 bg-[var(--control)]"
            />
            <div className="min-w-0 flex-1">
              {/* The whole row opens the profile, via the overlay. */}
              <Link
                href={`/u/${dev.login.toLowerCase()}`}
                className="truncate font-mono text-sm font-semibold text-[var(--card-foreground)] after:absolute after:inset-0 hover:text-[var(--accent)] focus-visible:text-[var(--accent)] focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:rounded"
              >
                @{dev.login}
              </Link>
              <p className="truncate text-xs text-[var(--muted-foreground)]">
                {[dev.name, dev.location].filter(Boolean).join(" · ") ||
                  dev.bio ||
                  " "}
              </p>
            </div>
            <div className="hidden shrink-0 text-right sm:block">
              <div className="font-pixel text-sm tabular-nums text-[var(--card-foreground)]">
                {fmt.format(dev.followers)}
              </div>
              <div className="text-xs text-[var(--muted-foreground)]">
                followers
              </div>
            </div>
            <Link
              href={`/compare?vs=${encodeURIComponent(dev.login.toLowerCase())}`}
              // Keep crawlers on profiles: every duel is two GitHub fetches.
              rel="nofollow"
              className="relative z-10 shrink-0 border-2 border-[var(--border)] px-2 py-1 font-pixel text-[10px] uppercase text-[var(--muted-foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              aria-label={`Duel @${dev.login}`}
            >
              Duel
            </Link>
          </Reveal>
        ))}
      </ol>

      {/* What lib/top-developers.ts does, in words: people (and answer
          engines) ask how these lists are ranked and why someone is missing. */}
      <section aria-labelledby="method-heading" className="mt-12 max-w-2xl">
        <h2
          id="method-heading"
          className="font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
        >
          How this list is made
        </h2>
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">
          {isDemo ? (
            <>
              This demo uses local sample accounts and placeholder follower
              counts instead of live GitHub search results. In the live app,
              this {kind === "language" ? "language" : "location"} list comes
              from GitHub&apos;s own user search. Live results include only
              accounts with more than 100 followers, leave out organisations,
              and show up to 30 of the most-followed users.
            </>
          ) : (
            <>
              {kind === "language" ? (
                <>
                  It comes from GitHub&apos;s own user search for {crumb}:
                  people whose repositories GitHub matches to {crumb}.
                </>
              ) : (
                <>
                  It comes from GitHub&apos;s own user search: people who put{" "}
                  {crumb} in the location on their GitHub profile, so anyone who
                  leaves it blank or writes only a city isn&apos;t matched.
                </>
              )}{" "}
              Only accounts with more than 100 followers count, organisations
              are left out, and up to 30 of the most followed are shown. The
              list refreshes daily. Followers measure reach, not skill: open a
              profile to see the streak, contributions and where they&apos;d
              rank on DevTrack.
            </>
          )}
        </p>
      </section>

      <section aria-labelledby="more-heading" className="mt-12">
        <h2
          id="more-heading"
          className="font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
        >
          {others.heading}
        </h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {others.links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="group flex items-center gap-2 border-2 border-[var(--border)] px-3 py-1.5 text-sm text-[var(--card-foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {link.icon}
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        {footer && (
          <p className="mt-8 text-sm text-[var(--muted-foreground)]">
            {footer}
          </p>
        )}
      </section>
    </div>
  );
}
