import type { Metadata } from "next";
import Form from "next/form";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { RankChart } from "@/components/admin/charts";
import {
  Avatar,
  Empty,
  FlagTags,
  PageHead,
  Panel,
  StatusTag,
  TierTag,
} from "@/components/admin/ui";
import Link from "@/components/Link";
import { getPlayer, listPlayers } from "@/lib/admin/data";
import {
  compareHref,
  MAX_COMPARE,
  parseFilters,
  type RawParams,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import type { PlayerDetail } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Compare" };

const ROWS: [label: string, value: (player: PlayerDetail) => ReactNode][] = [
  ["Status", (p) => <StatusTag status={p.status} />],
  ["Flags", (p) => (p.flags.length ? <FlagTags flags={p.flags} /> : "None")],
  ["Rank", (p) => formatNumber(p.rank)],
  ["Score", (p) => formatNumber(p.score)],
  ["Tier", (p) => <TierTag tier={p.tier} />],
  ["Level", (p) => formatNumber(p.level)],
  ["Streak", (p) => formatNumber(p.streak)],
  ["Commits", (p) => formatNumber(p.commits)],
  ["Pull requests", (p) => formatNumber(p.prs)],
  ["Reviews", (p) => formatNumber(p.reviews)],
  ["Active days, last year", (p) => formatNumber(p.active_days)],
  ["Repositories", (p) => formatNumber(p.repos)],
  // What the flags are about.
  ["Commits, 30 days", (p) => formatNumber(p.commits_30d)],
  ["Active days, 30 days", (p) => formatNumber(p.active_days_30d)],
  ["Commits per active day, 30 days", (p) => formatNumber(p.commits_per_day)],
  ["Pull requests, 30 days", (p) => formatNumber(p.prs_30d)],
  ["Reviews, 30 days", (p) => formatNumber(p.reviews_30d)],
  ["Country", (p) => (p.country ? countryName(p.country) : "–")],
  ["State", (p) => p.region ?? "–"],
  ["City", (p) => p.city ?? "–"],
  ["College", (p) => p.college ?? "–"],
  ["Source", (p) => p.source ?? "–"],
  ["Joined", (p) => formatDay(p.joined_at)],
];

/** The player with exactly this username. */
async function findPlayer(username: string) {
  const filters = parseFilters({ q: username, sort: "login", dir: "asc" });
  if (!filters.q) return undefined;
  const { rows } = await listPlayers(filters);
  return rows.find(
    ({ login }) => login.toLowerCase() === filters.q!.toLowerCase()
  );
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const asked = [...new Set(String(params.ids ?? "").split(","))]
    .filter(Boolean)
    .slice(0, MAX_COMPARE);
  const found = await Promise.all(asked.map((id) => getPlayer(id)));
  const players = found.filter((player) => player !== null);
  const ids = players.map(({ id }) => id);

  const add = typeof params.add === "string" ? params.add.trim() : "";
  const added = add && ids.length < MAX_COMPARE ? await findPlayer(add) : null;
  if (added) redirect(compareHref([...new Set([...ids, added.id])]));

  // One row per day, with each player's rank under p0, p1, …
  const days = new Map<string, Record<string, string | number | null>>();
  players.forEach(({ history }, i) => {
    for (const { day, rank } of history)
      days.set(day, { ...(days.get(day) ?? { day }), [`p${i}`]: rank });
  });
  const ranks = [...days.keys()].sort().map((day) => days.get(day)!);

  return (
    <>
      <PageHead
        title="Compare"
        note={`Up to ${MAX_COMPARE} players side by side. All-time numbers, unless a row says otherwise.`}
      />
      {players.length < MAX_COMPARE && (
        <Form
          key={ids.join()}
          action="/admin/compare"
          className="adm-controls"
          role="search"
        >
          <input type="hidden" name="ids" value={ids.join(",")} />
          <input
            className="adm-input"
            name="add"
            required
            maxLength={39}
            defaultValue={add}
            aria-label="GitHub username to add"
            placeholder="GitHub username"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="adm-btn">
            Add player
          </button>
          {add && (
            <p role="alert" className="adm-error">
              No player has the username {add}.
            </p>
          )}
        </Form>
      )}

      {players.length === 0 ? (
        <Empty>Add the first player by their GitHub username.</Empty>
      ) : (
        <>
          <div className="adm-scroll">
            <table className="adm-table adm-compare">
              <caption className="sr-only">Players side by side</caption>
              <thead>
                <tr>
                  <td />
                  {players.map((player) => (
                    <th key={player.id} scope="col">
                      <Link
                        className="adm-player"
                        href={`/admin/players/${encodeURIComponent(player.id)}`}
                      >
                        <Avatar id={player.github_id} />
                        {player.login}
                      </Link>
                      <Link
                        className="adm-link"
                        href={compareHref(ids.filter((id) => id !== player.id))}
                        aria-label={`Remove ${player.login}`}
                      >
                        Remove
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([label, value]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {players.map((player) => (
                      <td key={player.id}>{value(player)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Panel title="Rank" note="All-time board, last 90 days">
            {ranks.length > 0 ? (
              <RankChart
                data={ranks}
                players={players.map(({ login }, i) => ({
                  key: `p${i}`,
                  name: login,
                }))}
              />
            ) : (
              <Empty>No rank was saved in the last 90 days.</Empty>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
