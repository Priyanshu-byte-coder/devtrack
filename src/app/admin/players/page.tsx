import { ArrowDown, ArrowUp, Download, X } from "lucide-react";
import type { Metadata } from "next";
import PlayerControls from "@/components/admin/PlayerControls";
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
  PAGE_SIZE,
  parseFilters,
  playersHref,
  type PlayerFilters,
  type RawParams,
  type Sort,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { STATUS_LABEL } from "@/lib/admin/types";
import { TIERS } from "@/lib/gamification/scoring";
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

/** `first` is the direction a column starts in when you sort by it. */
const COLUMNS: {
  label: string;
  sort?: Sort;
  first?: "asc" | "desc";
  number?: boolean;
}[] = [
  { label: "Player", sort: "login", first: "asc" },
  { label: "Status" },
  { label: "Rank", sort: "rank", first: "asc", number: true },
  { label: "Score", sort: "score", number: true },
  { label: "Tier" },
  { label: "Commits", sort: "commits", number: true },
  { label: "Per active day", sort: "rate", number: true },
  { label: "PRs", sort: "prs", number: true },
  { label: "Streak", sort: "streak", number: true },
  { label: "Country" },
  { label: "Joined", sort: "joined" },
];

/** What is filtered now, each with the filters that are left without it. */
function activeFilters(filters: PlayerFilters) {
  const chips: { label: string; without: Partial<PlayerFilters> }[] = [];
  const add = (label: string, ...keys: (keyof PlayerFilters)[]) =>
    chips.push({
      label,
      without: Object.fromEntries(keys.map((key) => [key, undefined])),
    });
  const range = (name: string, min?: number | string, max?: number | string) =>
    min !== undefined && max !== undefined
      ? `${name}: ${min} to ${max}`
      : min !== undefined
        ? `${name}: from ${min}`
        : `${name}: up to ${max}`;

  if (filters.q) add(`Username: ${filters.q}`, "q");
  for (const tier of filters.tiers ?? [])
    chips.push({
      label: `Tier: ${tier}`,
      without: { tiers: filters.tiers!.filter((other) => other !== tier) },
    });
  if (filters.status) add(`Status: ${STATUS_LABEL[filters.status]}`, "status");
  if (filters.country)
    add(`Country: ${countryName(filters.country)}`, "country");
  if (filters.new) add(`New in ${filters.new} days`, "new");
  if (filters.joined_from || filters.joined_to)
    add(
      range("Joined", filters.joined_from, filters.joined_to),
      "joined_from",
      "joined_to"
    );
  for (const [name, min, max] of [
    ["Score", "score_min", "score_max"],
    ["Commits", "commits_min", "commits_max"],
    ["Streak", "streak_min", "streak_max"],
  ] as const) {
    if (filters[min] !== undefined || filters[max] !== undefined)
      add(range(name, filters[min], filters[max]), min, max);
  }
  if (filters.rank_max) add(`Top ${filters.rank_max}`, "rank_max");
  if (filters.flagged) add("Flagged", "flagged");
  if (filters.sponsor) add("Sponsor", "sponsor");
  return chips;
}

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const filters = parseFilters(await searchParams);
  const { total, rows, countries } = await listPlayers(filters);
  const chips = activeFilters(filters);
  const here = playersHref({ ...filters, page: 1 });
  const exportHref = here.replace("/admin/players", "/api/admin/export");

  return (
    <>
      <PageHead
        title="Players"
        note={`${formatNumber(total)} ${total === 1 ? "player" : "players"}${chips.length ? " match" : ""}`}
      >
        {total > 0 && (
          // A download, not a page: no client-side navigation.
          <a
            className="adm-btn"
            href={exportHref}
            title={
              total > EXPORT_LIMIT
                ? `The first ${formatNumber(EXPORT_LIMIT)} players`
                : undefined
            }
          >
            <Download aria-hidden="true" />
            Export CSV
          </a>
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

      <div className="adm-filters">
        <PlayerControls
          filters={filters}
          countries={countries
            .map((code) => ({ code, name: countryName(code) }))
            .sort((a, b) => a.name.localeCompare(b.name))}
        />
        <ul className="adm-tierpick" aria-label="Filter by tier">
          {TIERS.toReversed().map((tier) => {
            const on = filters.tiers?.includes(tier) ?? false;
            const tiers = on
              ? filters.tiers!.filter((other) => other !== tier)
              : [...(filters.tiers ?? []), tier];
            return (
              <li key={tier}>
                <Link
                  href={playersHref({ ...filters, tiers, page: 1 })}
                  scroll={false}
                  data-tier={tier}
                  data-on={on || undefined}
                  aria-label={`${on ? "Remove" : "Add"} tier filter: ${tier}`}
                >
                  {tier}
                </Link>
              </li>
            );
          })}
        </ul>
        {chips.length > 0 && (
          <ul className="adm-chips" aria-label="Active filters">
            {chips.map(({ label, without }) => (
              <li key={label}>
                <Link
                  href={playersHref({ ...filters, ...without, page: 1 })}
                  scroll={false}
                  aria-label={`Remove filter ${label}`}
                >
                  {label}
                  <X aria-hidden="true" />
                </Link>
              </li>
            ))}
            <li>
              <Link href="/admin/players" scroll={false} className="adm-link">
                Clear all
              </Link>
            </li>
          </ul>
        )}
      </div>

      {rows.length === 0 ? (
        <Empty>
          {total > 0
            ? "There is no such page. Go back to the first one."
            : chips.length
              ? "No player matches these filters. Remove one to see more."
              : "No players yet."}
        </Empty>
      ) : (
        <div className="adm-scroll">
          <table className="adm-table" data-cards>
            <caption className="sr-only">Players</caption>
            <thead>
              <tr>
                {COLUMNS.map(({ label, sort, first = "desc", number }) => {
                  const active = sort !== undefined && filters.sort === sort;
                  const flip = filters.dir === "asc" ? "desc" : "asc";
                  const Arrow = filters.dir === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <th
                      key={label}
                      scope="col"
                      data-number={number}
                      aria-sort={
                        active
                          ? filters.dir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      {sort ? (
                        <Link
                          scroll={false}
                          href={playersHref({
                            ...filters,
                            sort,
                            dir: active ? flip : first,
                            page: 1,
                          })}
                        >
                          {label}
                          {active && <Arrow aria-hidden="true" />}
                        </Link>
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
                  <td data-label="Joined">{formatDay(player.joined_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        page={filters.page}
        pageSize={PAGE_SIZE}
        total={total}
        href={(page) => playersHref({ ...filters, page })}
      />
    </>
  );
}
