import type { Metadata } from "next";
import { ActiveChart } from "@/components/admin/charts";
import { Avatar, Empty, PageHead, Panel } from "@/components/admin/ui";
import Link from "@/components/Link";
import { getGrowth } from "@/lib/admin/data";
import type { RawParams } from "@/lib/admin/filters";
import { formatDay, formatNumber, formatTime } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { share } from "@/lib/admin/share";
import { FEATURE_LABEL } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Growth" };

const DAY = 86_400_000;
const PERIODS = [7, 30, 90];
const DEFAULT_PERIOD = 30;

const plus = (day: string, days: number) =>
  formatDay(new Date(Date.parse(day) + days * DAY).toISOString());

/** The period's players from this source, whatever the campaign. */
function sourceHref(source: string, days: number) {
  const from = new Date(Date.now() - (days - 1) * DAY)
    .toISOString()
    .slice(0, 10);
  return `/admin/players?${new URLSearchParams({ source, joined_from: from })}`;
}

export default async function GrowthPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const wanted = (await searchParams).days;
  const days =
    PERIODS.find((period) => String(period) === wanted) ?? DEFAULT_PERIOD;
  const growth = await getGrowth(days);
  const { digest, active, active_since } = growth;
  const members = growth.countries.reduce((sum, { users }) => sum + users, 0);
  const weeks = growth.weeks.toReversed();

  return (
    <>
      <PageHead
        title="Growth"
        note="Only accounts that still exist are counted, so past numbers fall when someone deletes theirs. Days are in UTC."
      />
      <nav className="adm-tabs" aria-label="Period">
        {PERIODS.map((period) => (
          <Link
            key={period}
            href={
              period === DEFAULT_PERIOD
                ? "/admin/growth"
                : `/admin/growth?days=${period}`
            }
            aria-current={period === days ? "page" : undefined}
          >
            {period} days
          </Link>
        ))}
      </nav>

      <div className="adm-split">
        <Panel
          title="Where sign-ups came from"
          note={
            growth.tracking_since
              ? `${formatNumber(growth.known_source)} of ${formatNumber(growth.signups)} sign-ups in the last ${days} days have a known source. Recorded since ${formatDay(growth.tracking_since)}.`
              : `${formatNumber(growth.signups)} sign-ups in the last ${days} days. Sources start counting with the first sign-up after the deploy.`
          }
        >
          {growth.sources.length > 0 ? (
            <>
              <div className="adm-scroll">
                <table className="adm-table" data-cards>
                  <caption className="sr-only">
                    Sign-ups by source, last {days} days
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Source</th>
                      <th scope="col">Campaign</th>
                      <th scope="col" data-number>
                        Sign-ups
                      </th>
                      <th scope="col" data-number>
                        Set a goal
                      </th>
                      <th scope="col" data-number>
                        Came back
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {growth.sources.map((row) => (
                      <tr key={`${row.source} ${row.campaign}`}>
                        <th scope="row" data-wrap>
                          {row.source === null ? (
                            "Unknown"
                          ) : (
                            <Link
                              className="adm-link"
                              href={sourceHref(row.source, days)}
                            >
                              {row.source}
                            </Link>
                          )}
                        </th>
                        <td data-label="Campaign">{row.campaign ?? "–"}</td>
                        <td data-label="Sign-ups" data-number>
                          {formatNumber(row.signups)}
                        </td>
                        <td data-label="Set a goal" data-number>
                          {share(row.set_goal, row.signups)}
                        </td>
                        <td data-label="Came back" data-number>
                          {share(row.came_back, row.could_return)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="adm-note">
                Unknown isn&apos;t the same as direct: many apps hide where a
                visitor came from. Came back means a visit 7 or more days after
                joining, out of those who joined that long ago. A dash means
                it&apos;s too early to tell.
              </p>
            </>
          ) : (
            <Empty>Nobody signed up in the last {days} days.</Empty>
          )}
        </Panel>

        <Panel
          title="Members who brought people"
          note={`Sign-ups in the last ${days} days that arrived on a member's profile or personal link`}
        >
          {growth.members.length > 0 ? (
            <ol className="adm-ranking">
              {growth.members.map((member) => (
                <li key={member.id}>
                  <Link
                    className="adm-player"
                    href={`/admin/players/${encodeURIComponent(member.id)}`}
                  >
                    <Avatar id={member.github_id} />
                    {member.login}
                  </Link>
                  <b>{formatNumber(member.signups)}</b>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>
              {growth.tracking_since
                ? "Nobody yet in this period."
                : "Starts counting after the deploy."}
            </Empty>
          )}
        </Panel>
      </div>

      <Panel
        title="Weekly active people"
        note={
          active.length > 0
            ? `${formatNumber(active[active.length - 1].active_7d)} people opened DevTrack signed in during the last 7 days. Each point covers the 7 days up to it.`
            : "People who opened DevTrack signed in during the last 7 days"
        }
      >
        {active.length > 0 ? (
          <ActiveChart data={active} />
        ) : (
          <Empty>
            {active_since
              ? `Counting since ${formatDay(active_since)}. The first full week is ready on ${plus(active_since, 6)}.`
              : "Starts counting after the deploy."}
          </Empty>
        )}
      </Panel>

      <Panel
        title="By the week they joined"
        note="The last 12 weeks, Monday to Sunday. The two newest weeks can still rise."
      >
        <div className="adm-scroll">
          <table className="adm-table" data-cards>
            <caption className="sr-only">
              What new members did, by the week they joined
            </caption>
            <thead>
              <tr>
                <th scope="col">Week of</th>
                <th scope="col" data-number>
                  Joined
                </th>
                <th scope="col" data-number>
                  Closed the tour
                </th>
                <th scope="col" data-number>
                  Goal in 7 days
                </th>
                <th scope="col" data-number>
                  Back in week 2
                </th>
                <th scope="col" data-number>
                  Left the leaderboard
                </th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week.week}>
                  <th scope="row">{formatDay(week.week)}</th>
                  <td data-label="Joined" data-number>
                    {formatNumber(week.joined)}
                  </td>
                  <td data-label="Closed the tour" data-number>
                    {share(week.toured, week.joined)}
                  </td>
                  <td data-label="Goal in 7 days" data-number>
                    {share(week.goal_7d, week.joined)}
                  </td>
                  <td data-label="Back in week 2" data-number>
                    {share(week.back_week_2, week.joined)}
                  </td>
                  <td data-label="Left the leaderboard" data-number>
                    {share(week.left_board, week.joined)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="adm-note">
          Back in week 2 means a visit 7 to 13 days after joining. It shows a
          dash until those days are over for everyone in the week, and for weeks
          before visits were recorded. Leaving the leaderboard is only known for
          weeks since November 2026, when new accounts began to join it by
          default.
        </p>
      </Panel>

      <div className="adm-thirds">
        <Panel
          title="Weekly digest"
          note="Whether the email reaches members, as of now"
        >
          <dl className="adm-facts">
            <dt>Can get it</dt>
            <dd>{formatNumber(digest.reachable)}</dd>
            <dt>Got one in 7 days</dt>
            <dd>{formatNumber(digest.got_one_7d)}</dd>
            <dt>Overdue</dt>
            <dd>{formatNumber(digest.overdue)}</dd>
            <dt>No email address</dt>
            <dd>{formatNumber(digest.no_email)}</dd>
            <dt>Turned off</dt>
            <dd>{formatNumber(digest.off)}</dd>
            <dt>Last one sent</dt>
            <dd>
              {digest.last_sent_at ? formatTime(digest.last_sent_at) : "Never"}
            </dd>
          </dl>
          <p className="adm-note">
            Overdue: nothing sent for over 8 days, without a quiet week to
            explain it. If it keeps growing, the job is failing or its daily
            sending limit is too low.
          </p>
        </Panel>

        <Panel title="People who left">
          <dl className="adm-facts">
            <dt>Deleted their account, last {days} days</dt>
            <dd>{formatNumber(growth.deleted_in_period)}</dd>
            <dt>Left the leaderboard, in total</dt>
            <dd>{formatNumber(growth.left_board_total)}</dd>
          </dl>
          <p className="adm-note">
            Deletions are counted since the deploy, without saying who left. The
            leaderboard number covers members who joined since 4 November 2026
            and leaves out players hidden by an admin.
          </p>
        </Panel>

        <Panel
          title="Features used"
          note={`Ever used or connected, out of ${formatNumber(members)} members`}
        >
          <ul className="adm-bars">
            {growth.features.map(({ name, users }) => (
              <li key={name}>
                <span>{FEATURE_LABEL[name]}</span>
                <b>{formatNumber(users)}</b>
                <i
                  aria-hidden="true"
                  style={{ width: `${(users / Math.max(1, members)) * 100}%` }}
                />
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel
        title="Countries"
        note="Guessed from the location on GitHub, unless the member set it"
      >
        {growth.countries.length > 0 ? (
          <div className="adm-scroll" data-short>
            <table className="adm-table">
              <caption className="sr-only">Members by country</caption>
              <thead>
                <tr>
                  <th scope="col">Country</th>
                  <th scope="col" data-number>
                    Members
                  </th>
                  <th scope="col" data-number>
                    New in 30 days
                  </th>
                </tr>
              </thead>
              <tbody>
                {growth.countries.map(({ country, users, new_30d }) => (
                  <tr key={country ?? ""}>
                    <th scope="row">
                      {country ? countryName(country) : "Unknown"}
                    </th>
                    <td data-number>{formatNumber(users)}</td>
                    <td data-number>{formatNumber(new_30d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No members yet.</Empty>
        )}
      </Panel>
    </>
  );
}
