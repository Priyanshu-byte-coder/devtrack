import { useTranslations } from "next-intl";
import {
  BadgeCup,
  BadgeProgress,
  BadgeValue,
  ClosestTag,
} from "@/components/gamification/Badge";
import {
  closestBadge,
  evaluateHallOfFame,
  maxMedals,
  medalCount,
  type TrackResult,
} from "@/lib/gamification/achievements";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";

const LOGO_LIMIT = 24;

function Track({ r, closest }: { r: TrackResult; closest: boolean }) {
  const t = useTranslations("badges");
  const name = t(`name.${r.track.id}`);
  const about = t(`about.${r.track.id}`);
  return (
    <li data-tier={r.tier ?? "none"} data-closest={closest || undefined}>
      <div className="pf-shelf__stand" data-tier={r.next?.tier}>
        {closest && <ClosestTag r={r} />}
        <BadgeCup r={r} />
      </div>
      <p className="pf-shelf__plaque">
        {r.tier ? TIER_STYLE[r.tier].label : t("locked")}
      </p>
      <h3 title={about}>
        {name}
        {about !== name && <span className="sr-only">: {about}</span>}
      </h3>
      <p className="pf-shelf__value">
        <BadgeValue r={r} />
      </p>
      <BadgeProgress r={r} />
    </li>
  );
}

/**
 * The trophy room: one badge per kind of work on a long shelf, the one
 * closest to its next tier first, plus the 1k+ star projects the member has merged into.
 */
export default function HallOfFame({
  data,
  isOwner,
  showOpenSource,
}: {
  data: HallOfFameData;
  isOwner: boolean;
  showOpenSource: boolean;
}) {
  const t = useTranslations("badges");
  const tShare = useTranslations("shareStudio");
  const results = evaluateHallOfFame(data.stats);
  const closest = closestBadge(results);
  // Only the closest one moves; the rest keep their places.
  const shelf = closest
    ? [closest, ...results.filter((r) => r !== closest)]
    : results;
  const shown = data.orgs.slice(0, LOGO_LIMIT);
  const headingId = `hall-of-fame-${data.login.toLowerCase()}`;

  return (
    <section id="badges" className="nd-section" aria-labelledby={headingId}>
      <div className="pf-title">
        <h2 id={headingId} className="nd-h2">
          {t("title")}
        </h2>
        <p>
          {t.rich("count", {
            won: medalCount(results),
            total: maxMedals(results),
            b: (won) => <b>{won}</b>,
          })}
        </p>
      </div>
      <ul className="pf-shelf">
        {shelf.map((r) => (
          <Track key={r.track.id} r={r} closest={r === closest} />
        ))}
      </ul>

      {showOpenSource && (
        <div className="pf-orgs">
          <h3 className="nd-h3">{t("projects.title")}</h3>
          {data.orgs.length === 0 ? (
            <p>{t("projects.empty")}</p>
          ) : (
            <>
              <p>{t("projects.about")}</p>
              <ul>
                {shown.map((org) => (
                  <li key={org.owner}>
                    <a
                      href={`https://github.com/${encodeURIComponent(org.owner)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={org.owner}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
                      <img
                        src={`https://github.com/${encodeURIComponent(org.owner)}.png?size=176`}
                        alt={org.owner}
                        width={88}
                        height={88}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                  </li>
                ))}
                {data.orgs.length > shown.length && (
                  <li>
                    {t("projects.more", {
                      count: data.orgs.length - shown.length,
                    })}
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
      )}

      {isOwner && (
        <a href="#readme-badges" className="nd-btn nd-btn-alt pf-to-readme">
          {tShare("onReadme")}
        </a>
      )}
    </section>
  );
}
