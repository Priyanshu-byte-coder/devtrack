import { ArrowDown, ArrowUp } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ExportButton from "@/components/admin/ExportButton";
import PlayerControls from "@/components/admin/PlayerControls";
import PlayerFilterState, {
  FilterLink,
} from "@/components/admin/PlayerFilterState";
import ScrollBox from "@/components/admin/ScrollBox";
import {
  Avatar,
  Empty,
  FlagTags,
  PageHead,
  Pager,
  StatusTag,
  TierTag,
} from "@/components/admin/ui";
import Link from "@/components/Link";
import { EXPORT_LIMIT, listPlayers } from "@/lib/admin/data";
import {
  lastPage,
  PAGE_SIZE,
  parseFilters,
  playersHref,
  SORT_BY,
  type PlayerFilters,
  type RawParams,
  type Sort,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Players" };

const VIEWS: { label: string; filters: Partial<PlayerFilters> }[] = [
  { label: "All", filters: {} },
  { label: "New this week", filters: { new: 7 } },
  {
    label: "Top 100",
    filters: { rank_max: 100, sort: "rank", dir: "asc" },
  },
  { label: "Flagged", filters: { flagged: true, sort: "rate" } },
  { label: "Hidden", filters: { status: "hidden" } },
];

const COLUMNS: { label: string; sort?: Sort; number?: boolean }[] = [
  { label: SORT_BY.login.label, sort: "login" },
  { label: "Status" },
  { label: SORT_BY.rank.label, sort: "rank", number: true },
  { label: SORT_BY.score.label, sort: "score", number: true },
  { label: "Tier" },
  { label: SORT_BY.commits.label, sort: "commits", number: true },
  { label: SORT_BY.rate.label, sort: "rate", number: true },
  { label: SORT_BY.prs.label, sort: "prs", number: true },
  { label: SORT_BY.streak.label, sort: "streak", number: true },
  { label: "Country" },
  { label: "Source" },
  { label: SORT_BY.joined.label, sort: "joined" },
];

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const filters = parseFilters(await searchParams);
  const { total, rows, countries, sources } = await listPlayers(filters);
  if (rows.length === 0 && total > 0)
    redirect(playersHref({ ...filters, page: lastPage(total) }));
  const here = playersHref({ ...filters, page: 1 });
  const { sort, dir, page, ...picked } = filters;
  const filtered = Object.keys(picked).length > 0;

  return (
    <PlayerFilterState filters={filters}>
      <PageHead
        title="Players"
        note={
          <>
            <span>
              {formatNumber(total)} {total === 1 ? "player" : "players"}
              {filtered && " match"}
            </span>
            {total > EXPORT_LIMIT && (
              <span>
                The CSV stops at {formatNumber(EXPORT_LIMIT)}: narrow the
                filters to get the rest.
              </span>
            )}
          </>
        }
      >
        {total > 0 && (
          <ExportButton
            href={here.replace("/admin/players", "/api/admin/export")}
          />
        )}
      </PageHead>

      <nav className="adm-tabs" aria-label="Quick views">
        {VIEWS.map((view) => {
          const href = playersHref(view.filters);
          return (
            <Link
              key={view.label}
              href={href}
              aria-current={href === here ? "page" : undefined}
            >
              {view.label}
            </Link>
          );
        })}
      </nav>

      <PlayerControls
        countries={countries
          .map((code) => ({ code, name: countryName(code) }))
          .sort((a, b) => a.name.localeCompare(b.name))}
        sources={sources}
      />

      {rows.length === 0 ? (
        <Empty>
          {filtered
            ? "No player matches these filters. Remove one to see more."
            : "No players yet."}
        </Empty>
      ) : (
        <ScrollBox top={playersHref(filters)}>
          <table className="adm-table" data-cards>
            <caption className="sr-only">Players</caption>
            <thead>
              <tr>
                {COLUMNS.map(({ label, sort: by, number }) => {
                  const active = by !== undefined && by === sort;
                  const flip = dir === "asc" ? "desc" : "asc";
                  const Arrow = dir === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <th
                      key={label}
                      scope="col"
                      data-number={number}
                      aria-sort={
                        active
                          ? dir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      {by ? (
                        <FilterLink
                          change={{
                            sort: by,
                            dir: active ? flip : SORT_BY[by].first,
                          }}
                        >
                          {label}
                          {active && <Arrow aria-hidden="true" />}
                        </FilterLink>
                      ) : (
                        label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((player) => (
                <tr key={player.id}>
                  <th scope="row">
                    <Link
                      className="adm-player"
                      href={`/admin/players/${encodeURIComponent(player.id)}`}
                    >
                      <Avatar id={player.github_id} />
                      {player.login}
                    </Link>
                    <FlagTags flags={player.flags} />
                  </th>
                  <td data-label="Status">
                    <StatusTag status={player.status} />
                  </td>
                  <td data-label="Rank" data-number>
                    {formatNumber(player.rank)}
                  </td>
                  <td data-label="Score" data-number>
                    {formatNumber(player.score)}
                  </td>
                  <td data-label="Tier">
                    <TierTag tier={player.tier} />
                  </td>
                  <td data-label="Commits" data-number>
                    {formatNumber(player.commits)}
                  </td>
                  <td data-label="Per active day" data-number>
                    {formatNumber(player.commits_per_day)}
                  </td>
                  <td data-label="PRs" data-number>
                    {formatNumber(player.prs)}
                  </td>
                  <td data-label="Streak" data-number>
                    {formatNumber(player.streak)}
                  </td>
                  <td data-label="Country">
                    {player.country ? countryName(player.country) : "–"}
                  </td>
                  <td data-label="Source">{player.source ?? "–"}</td>
                  <td data-label="Joined">{formatDay(player.joined_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      )}
      <Pager
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        href={(to) => playersHref({ ...filters, page: to })}
      />
    </PlayerFilterState>
  );
}
