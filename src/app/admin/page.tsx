import { AlertTriangle, CircleCheck } from "lucide-react";
import { SignupsChart } from "@/components/admin/charts";
import { PageHead, Panel, TierTag } from "@/components/admin/ui";
import Link from "@/components/Link";
import { getOverview, listJobs } from "@/lib/admin/data";
import { playersHref } from "@/lib/admin/filters";
import { formatNumber, timeAgo } from "@/lib/admin/format";
import { JOB_STATE_LABEL, jobStates, needsAttention } from "@/lib/admin/jobs";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { TIERS } from "@/lib/gamification/scoring";

export default async function OverviewPage() {
  await requireAdminPage();
  const [overview, jobRows] = await Promise.all([getOverview(), listJobs()]);
  const lateJobs = jobStates(jobRows).filter((job) =>
    needsAttention(job.state)
  );
  const stats = [
    { label: "Players", value: overview.players, href: playersHref({}) },
    {
      label: "New in 7 days",
      value: overview.new_7,
      href: playersHref({ new: 7 }),
    },
    {
      label: "New in 30 days",
      value: overview.new_30,
      href: playersHref({ new: 30 }),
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
        {stats.map(({ label, value, href }) => (
          <li key={label}>
            <Link href={href}>
              {label}
              <b>{formatNumber(value)}</b>
            </Link>
          </li>
        ))}
      </ul>

      <Panel title="Needs attention">
        {overview.flagged === 0 && lateJobs.length === 0 ? (
          <p className="adm-clear">
            <CircleCheck aria-hidden="true" />
            No flagged players and no late jobs.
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
        <Panel title="Sign-ups per day" note="Last 30 days, UTC">
          <SignupsChart data={overview.signups} />
        </Panel>
        <Panel title="Tiers" note="Listed players, all-time board">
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
    </>
  );
}
