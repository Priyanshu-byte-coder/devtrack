import { AlertTriangle, CircleCheck } from "lucide-react";
import SignupsPanel from "@/components/admin/SignupsPanel";
import {
  Bars,
  Change,
  Empty,
  PageHead,
  Panel,
  TierTag,
} from "@/components/admin/ui";
import Link from "@/components/Link";
import { getOverview, listJobs, listPlaces } from "@/lib/admin/data";
import { placePlayersHref, placesHref, playersHref } from "@/lib/admin/filters";
import { formatNumber, timeAgo } from "@/lib/admin/format";
import { JOB_STATE_LABEL, jobStates, needsAttention } from "@/lib/admin/jobs";
import { requireAdminPage } from "@/lib/admin/require-admin";
import type { PlaceKind } from "@/lib/admin/types";
import { TIERS } from "@/lib/gamification/scoring";

const GROWING = [
  { kind: "region", title: "Growing states" },
  { kind: "college", title: "Growing colleges" },
] as const;

const mostNew = (kind: PlaceKind) =>
  listPlaces({ kind, sort: "new", dir: "desc", page: 1 }, 5);

export default async function OverviewPage() {
  await requireAdminPage();
  const [overview, jobRows, ...growing] = await Promise.all([
    getOverview(),
    listJobs(),
    ...GROWING.map(({ kind }) => mostNew(kind)),
  ]);
  const lateJobs = jobStates(jobRows).filter((job) =>
    needsAttention(job.state)
  );
  // The days of the chart, so a list has as many players as its number.
  const since = overview.signups[0]?.day;
  const stats = [
    { label: "Players", value: overview.players, href: playersHref({}) },
    {
      label: "New in 7 days",
      value: overview.new_7,
      before: overview.previous_7,
      period: "7 days",
      href: playersHref({ new: 7 }),
    },
    {
      label: "New in 30 days",
      value: overview.new_30,
      before: overview.previous_30,
      period: "30 days",
      href: playersHref({ joined_from: since }),
    },
    {
      label: "Listed",
      value: overview.listed,
      href: playersHref({ status: "listed" }),
    },
    {
      label: "Hidden",
      value: overview.hidden,
      href: playersHref({ status: "hidden" }),
    },
  ];
  const most = Math.max(1, ...Object.values(overview.tiers));

  return (
    <>
      <PageHead title="Overview" />
      <ul className="adm-stats">
        {stats.map(({ label, value, href, before, period }) => (
          <li key={label}>
            <Link href={href}>
              {label}
              <b>{formatNumber(value)}</b>
              {before !== undefined && (
                <Change now={value} before={before} period={period} />
              )}
            </Link>
          </li>
        ))}
      </ul>

      <Panel title="Needs attention">
        {overview.flagged === 0 && lateJobs.length === 0 ? (
          <p className="adm-clear">
            <CircleCheck aria-hidden="true" />
            No flagged players, and no late or failed jobs.
          </p>
        ) : (
          <ul className="adm-attention">
            {overview.flagged > 0 && (
              <li>
                <AlertTriangle aria-hidden="true" />
                <span>
                  <b>
                    {formatNumber(overview.flagged)} listed{" "}
                    {overview.flagged === 1 ? "player has" : "players have"}{" "}
                    unusual numbers
                  </b>
                </span>
                <Link href="/admin/review" className="adm-btn">
                  Review players
                </Link>
              </li>
            )}
            {lateJobs.map((job) => (
              <li key={job.name}>
                <AlertTriangle aria-hidden="true" />
                <span>
                  <b>
                    {job.label}: {JOB_STATE_LABEL[job.state].toLowerCase()}.
                  </b>
                  {job.updatedAt && ` Last run ${timeAgo(job.updatedAt)}.`}
                  {job.succeededAt &&
                    ` Last finished ${timeAgo(job.succeededAt)}.`}
                </span>
                <Link href="/admin/jobs" className="adm-btn">
                  Open jobs
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="adm-split">
        <SignupsPanel days={overview.signups} hours={overview.signups_24h} />
        <Panel
          title="Tiers"
          note={
            <>
              Listed players, all-time board.{" "}
              <Link className="adm-link" href="/admin/insights">
                Over time
              </Link>
            </>
          }
        >
          <ul className="adm-tiers">
            {TIERS.toReversed().map((tier) => {
              const count = overview.tiers[tier] ?? 0;
              return (
                <li key={tier} data-tier={tier}>
                  <Link href={playersHref({ tiers: [tier], status: "listed" })}>
                    <TierTag tier={tier} />
                    <span className="adm-tiers__bar" aria-hidden="true">
                      <i style={{ width: `${(count / most) * 100}%` }} />
                    </span>
                    <b>{formatNumber(count)}</b>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <div className="adm-pair">
        {GROWING.map(({ kind, title }, i) => {
          const rows = growing[i].rows.filter((place) => place.new_30 > 0);
          return (
            <Panel
              key={kind}
              title={title}
              note={
                <>
                  New players in 30 days.{" "}
                  <Link
                    className="adm-link"
                    href={placesHref({ kind, sort: "new" })}
                  >
                    See all
                  </Link>
                </>
              }
            >
              {rows.length > 0 ? (
                <Bars
                  rows={rows.map((place) => ({
                    key: `${place.country} ${place.key}`,
                    label: place.name,
                    count: place.new_30,
                    href: placePlayersHref(kind, place, {
                      joined_from: since,
                    }),
                  }))}
                />
              ) : (
                <Empty>No new player has set one.</Empty>
              )}
            </Panel>
          );
        })}
      </div>
    </>
  );
}
