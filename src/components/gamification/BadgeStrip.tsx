import Link from "@/components/Link";
import {
  byCloseness,
  closestBadge,
  evaluateHallOfFame,
} from "@/lib/gamification/achievements";
import { getHallOfFameForOwner } from "@/lib/gamification/hall-of-fame";
import { getUserByGithubId } from "@/lib/supabase";
import { getTranslations } from "next-intl/server";
import { BadgeCup, BadgeProgress, BadgeValue, ClosestTag } from "./Badge";

const SHOWN = 3;

/**
 * The signed-in member's three badges closest to their next tier. It is their
 * own view, so it works for private profiles and counts stats they hide from
 * others.
 */
export default async function BadgeStrip({ githubId }: { githubId?: string }) {
  const user =
    process.env.PLAYWRIGHT_TEST === "true"
      ? { id: "fixture-1", github_login: "playwright-user" }
      : githubId
        ? await getUserByGithubId(githubId)
        : null;
  if (!user) return null;

  // Decoration: a database hiccup hides the strip, never the dashboard.
  const badges = await getHallOfFameForOwner(user.id, user.github_login).catch(
    () => null
  );
  if (!badges) return null;

  const t = await getTranslations("badges");
  const results = evaluateHallOfFame(badges.stats);
  const closest = closestBadge(results);

  return (
    <section className="badge-strip" aria-labelledby="badge-strip-title">
      <header>
        <h2 id="badge-strip-title" className="nd-h2">
          {t("stripTitle")}
        </h2>
        {badges.isPublic && (
          <Link
            href={`/u/${badges.login.toLowerCase()}#badges`}
            className="nd-link"
          >
            {t("seeAll", { count: results.length })}
          </Link>
        )}
      </header>
      {!badges.onBoard && <p>{t("joinToStart")}</p>}
      <ul>
        {byCloseness(results)
          .slice(0, SHOWN)
          .map((r) => (
            <li key={r.track.id} data-tier={r.tier ?? "none"}>
              <BadgeCup r={r} />
              <div>
                <div className="badge-strip__name">
                  <h3 className="nd-h3">{t(`name.${r.track.id}`)}</h3>
                  {r === closest && <ClosestTag r={r} />}
                </div>
                {r.value !== null && (
                  <p className="badge-strip__value">
                    <BadgeValue r={r} />
                  </p>
                )}
                <BadgeProgress r={r} />
              </div>
            </li>
          ))}
      </ul>
    </section>
  );
}
