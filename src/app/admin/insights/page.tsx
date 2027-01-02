import type { Metadata } from "next";
import ChartPanel from "@/components/admin/ChartPanel";
import { DaysChart, ScoreChart, SignupsChart } from "@/components/admin/charts";
import InsightControls from "@/components/admin/InsightControls";
import { Bars, Change, Empty, PageHead, Panel } from "@/components/admin/ui";
import Link from "@/components/Link";
import { getInsights, listPlaceOptions } from "@/lib/admin/data";
import {
  INSIGHT_RANGES,
  parseInsights,
  placesHref,
  playersHref,
  type PlayerFilters,
  type RawParams,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { TIERS } from "@/lib/gamification/scoring";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Insights" };

const BOARD_LINES = [
  { key: "listed", name: "Ranked" },
  { key: "streaking", name: "With a live streak" },
];

/** Days summed by seven, ending today. Days left over at the start are not shown. */
function perWeek(days: { from: string; count: number }[]) {
  const weeks: typeof days = [];
  for (let end = days.length; end >= 7; end -= 7) {
    const week = days.slice(end - 7, end);
    weeks.unshift({
      from: week[0].from,
      count: week.reduce((sum, { count }) => sum + count, 0),
    });
  }
  return weeks;
}

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const filters = parseInsights(await searchParams);
  const { days, ...place } = filters;
  const [insights, options] = await Promise.all([
    getInsights(filters),
    listPlaceOptions(),
  ]);
  const { board, growth, players, steps } = insights;
  const { label: period, step } = INSIGHT_RANGES.find((r) => r.days === days)!;
  const weekly = days === 365;
  const daily = growth.map(({ day, signups }) => ({
    from: day,
    count: signups,
  }));
  const signups = weekly ? perWeek(daily) : daily;
  /** Players with these filters, in the same place as the graphs. */
  const open = (more: Partial<PlayerFilters>) =>
    playersHref({ ...place, ...more });

  const scores = insights.scores.map(({ from, count }) => {
    const last = from === 900;
    return {
      range: last ? "900+" : `${from}–${from + 99}`,
      count,
      href: open({
        status: "listed",
        score_min: from,
        score_max: last ? undefined : from + 99,
      }),
    };
  });
  const tiers = TIERS.toReversed();
  const tierTop = Math.max(
    1,
    ...board.flatMap((day) => tiers.map((tier) => day[tier]))
  );
  const first = board[0]?.day;
  const last = board.at(-1)?.day;
  const saved = [
    step > 1 && `Every ${step} days`,
    first > growth[step - 1].day &&
      `First saved board shown: ${formatDay(first)}`,
    last && last < growth.at(-1)!.day && `Newest one: ${formatDay(last)}`,
  ]
    .filter(Boolean)
    .join(". ");

  const tops = [
    {
      title: "Top countries",
      all: placesHref({}),
      rows: insights.countries.map(({ key, players: count }) => ({
        key,
        label: countryName(key),
        count,
        href: open({ countries: [key], region: undefined, city: undefined }),
      })),
    },
    {
      title: "Top Indian states",
      all: placesHref({ kind: "region", country: "IN" }),
      rows: insights.states.map(({ key, name, players: count }) => ({
        key,
        label: name,
        count,
        href: open({ countries: ["IN"], region: name }),
      })),
    },
    {
      title: "Top colleges",
      all: placesHref({ kind: "college" }),
      rows: insights.colleges.map(({ key, name, players: count }) => ({
        key,
        label: name,
        count,
        href: open({ college: key }),
      })),
    },
  ];

  return (
    <>
      <PageHead
        title="Insights"
        note={
          <>
            <span>
              {formatNumber(players)} {players === 1 ? "player" : "players"}.
              Days are in UTC.
            </span>
            <span>
              Only accounts that still exist are counted, by the place they have
              now.
            </span>
            <Link className="adm-link" href="/admin/growth">
              Where they came from, and who stays
            </Link>
          </>
        }
      />
      <InsightControls filters={filters} options={options} />

      {players === 0 ? (
        <Empty>No player is in this place. Remove a filter to see more.</Empty>
      ) : (
        <>
          <div className="adm-pair">
            <ChartPanel
              title="Total players"
              columns={["Day", "Players"]}
              rows={growth.map(({ day, total }) => [formatDay(day), total])}
            >
              <DaysChart
                data={growth}
                series={[{ key: "total", name: "Players" }]}
                label={`Total players, now ${players}`}
                fromZero={false}
              />
            </ChartPanel>
            <ChartPanel
              title={weekly ? "Sign-ups per week" : "Sign-ups per day"}
              note={
                <>
                  {formatNumber(insights.signups)} in {days} days.{" "}
                  <Change
                    now={insights.signups}
                    before={insights.previous_signups}
                    period={weekly ? "year" : period}
                  />
                </>
              }
              columns={[weekly ? "Week of" : "Day", "Sign-ups"]}
              rows={signups.map(({ from, count }) => [formatDay(from), count])}
            >
              <SignupsChart data={signups} per={weekly ? "week" : "day"} />
            </ChartPanel>

            {board.length > 0 ? (
              <ChartPanel
                title="The board"
                note={saved}
                columns={["Day", ...BOARD_LINES.map(({ name }) => name)]}
                rows={board.map((day) => [
                  formatDay(day.day),
                  day.listed,
                  day.streaking,
                ])}
              >
                <DaysChart
                  data={board}
                  series={BOARD_LINES}
                  step={step}
                  label="Ranked players, and those with a live streak"
                />
              </ChartPanel>
            ) : (
              <Panel title="The board">
                <Empty>No board was saved in this period.</Empty>
              </Panel>
            )}
            <ChartPanel
              title="Scores"
              note="Listed players. Select a bar to open them."
              columns={["Score", "Players"]}
              rows={scores.map(({ range, count, href }) => [
                { text: range, href },
                count,
              ])}
            >
              <ScoreChart data={scores} />
            </ChartPanel>
          </div>

          {board.length > 0 && (
            <ChartPanel
              title="Tiers over time"
              note={["Players in each tier, all on the same scale", saved]
                .filter(Boolean)
                .join(". ")}
              columns={[
                "Day",
                ...tiers.map((t) => t[0].toUpperCase() + t.slice(1)),
              ]}
              rows={board.map((day) => [
                formatDay(day.day),
                ...tiers.map((tier) => day[tier]),
              ])}
            >
              <ul className="adm-multiples">
                {tiers.map((tier) => (
                  <li key={tier}>
                    <h3>
                      <Link
                        className="adm-tier"
                        data-tier={tier}
                        href={open({ tiers: [tier], status: "listed" })}
                      >
                        {tier}
                      </Link>
                      <b>{formatNumber(board.at(-1)![tier])}</b>
                    </h3>
                    <DaysChart
                      data={board}
                      series={[{ key: tier, name: "Players" }]}
                      step={step}
                      label={`Players in ${tier}, ${board.at(-1)![tier]} on ${formatDay(last!)}`}
                      max={tierTop}
                      small
                    />
                  </li>
                ))}
              </ul>
            </ChartPanel>
          )}

          <div className="adm-pair">
            <Panel
              title="From sign-up to board"
              note="Part of all players in this place, today"
            >
              <Bars
                share
                most={players}
                rows={[
                  {
                    key: "all",
                    label: "Signed up",
                    count: players,
                    href: open({}),
                  },
                  {
                    key: "public",
                    label: "Public profile",
                    count: steps.public,
                  },
                  {
                    key: "listed",
                    label: "Listed",
                    count: steps.listed,
                    href: open({ status: "listed" }),
                  },
                  {
                    key: "place",
                    label: "Place set",
                    count: steps.place,
                    href: open({ place: "set" }),
                  },
                  {
                    key: "college",
                    label: "College set",
                    count: steps.college,
                    href: open({ place: "college" }),
                  },
                ]}
              />
            </Panel>
            {tops.map(({ title, all, rows }) => (
              <Panel
                key={title}
                title={title}
                note={
                  <Link className="adm-link" href={all}>
                    Open Places
                  </Link>
                }
              >
                {rows.length > 0 ? (
                  <Bars rows={rows} />
                ) : (
                  <Empty>No player here has set one.</Empty>
                )}
              </Panel>
            ))}
          </div>
        </>
      )}
    </>
  );
}
