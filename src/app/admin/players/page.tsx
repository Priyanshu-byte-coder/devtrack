import { ArrowDown, ArrowUp, Download, X } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import BulkSelect, { SelectPlayer } from "@/components/admin/BulkSelect";
import {
  COLUMN_LABEL,
  COLUMN_SORT,
  NUMBER_COLUMNS,
} from "@/components/admin/columns";
import PlayerControls from "@/components/admin/PlayerControls";
import {
  ColumnPicker,
  DeleteView,
  SaveView,
} from "@/components/admin/TableTools";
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
import { isAdminId } from "@/lib/admin/access";
import {
  EXPORT_LIMIT,
  listPlaceOptions,
  listPlayers,
  listViews,
} from "@/lib/admin/data";
import {
  DEFAULT_COLUMNS,
  PAGE_SIZE,
  parseFilters,
  pickCountries,
  PLACE_STATE_LABEL,
  playersHref,
  playersQuery,
  RANGES,
  readParams,
  type Column,
  type PlayerFilters,
  type RawParams,
  type Sort,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import {
  STATUS_LABEL,
  type AdminPlayer,
  type PlaceOptions,
} from "@/lib/admin/types";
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

const cell: Record<Column, (player: AdminPlayer) => ReactNode> = {
  status: (p) => <StatusTag status={p.status} />,
  rank: (p) => formatNumber(p.rank),
  score: (p) => formatNumber(p.score),
  tier: (p) => <TierTag tier={p.tier} />,
  level: (p) => formatNumber(p.level),
  commits: (p) => formatNumber(p.commits),
  rate: (p) => formatNumber(p.commits_per_day),
  prs: (p) => formatNumber(p.prs),
  reviews: (p) => formatNumber(p.reviews),
  streak: (p) => formatNumber(p.streak),
  country: (p) => (p.country ? countryName(p.country) : "–"),
  region: (p) => p.region ?? "–",
  city: (p) => p.city ?? "–",
  college: (p) => p.college ?? "–",
  joined: (p) => formatDay(p.joined_at),
};

function SortHeader({
  label,
  sort,
  first,
  number,
  filters,
}: {
  label: string;
  sort?: Sort;
  /** The direction a column starts in when you sort by it. */
  first?: "asc" | "desc";
  number?: boolean;
  filters: PlayerFilters;
}) {
  const active = sort !== undefined && filters.sort === sort;
  const flip = filters.dir === "asc" ? "desc" : "asc";
  const Arrow = filters.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      data-number={number || undefined}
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
}

/** What is filtered now, each with the filters that are left without it. */
function activeFilters(filters: PlayerFilters, options: PlaceOptions) {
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
  for (const country of filters.countries ?? [])
    chips.push({
      label: `Country: ${countryName(country)}`,
      without: pickCountries(
        filters,
        filters.countries!.filter((other) => other !== country)
      ),
    });
  if (filters.region) add(`State: ${filters.region}`, "region", "city");
  if (filters.city) add(`City: ${filters.city}`, "city");
  if (filters.college) {
    const known = options.colleges.find(({ key }) => key === filters.college);
    add(`College: ${known?.name ?? filters.college}`, "college");
  }
  if (filters.place) add(PLACE_STATE_LABEL[filters.place], "place");
  if (filters.new) add(`New in ${filters.new} days`, "new");
  if (filters.joined_from || filters.joined_to)
    add(
      range("Joined", filters.joined_from, filters.joined_to),
      "joined_from",
      "joined_to"
    );
  for (const { key, label } of RANGES) {
    const min = `${key}_min` as const;
    const max = `${key}_max` as const;
    if (filters[min] !== undefined || filters[max] !== undefined)
      add(range(label, filters[min], filters[max]), min, max);
  }
  if (filters.rank_max) add(`Top ${filters.rank_max}`, "rank_max");
  if (filters.flagged) add("Flagged", "flagged");
  if (filters.sponsor) add("Sponsor", "sponsor");
  if (filters.checked !== undefined)
    add(filters.checked ? "Checked" : "Not checked", "checked");
  return chips;
}

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const filters = parseFilters(await searchParams);
  const [{ total, rows }, options, saved] = await Promise.all([
    listPlayers(filters),
    listPlaceOptions(),
    listViews(),
  ]);
  const chips = activeFilters(filters, options);
  const columns = filters.columns ?? DEFAULT_COLUMNS;
  const here = playersHref({ ...filters, page: 1 });
  const views = [
    ...VIEWS.map((view) => ({
      id: undefined,
      label: view.label,
      href: playersHref(view.filters),
    })),
    // Read like any URL, so a saved view can only hold known filters.
    ...saved.map(({ id, name, query }) => ({
      id,
      label: name,
      href: playersHref(parseFilters(readParams(query))),
    })),
  ];
  const view = views.find(({ href }) => href === here);
  const exportHref = here.replace("/admin/players", "/api/admin/export");

  return (
    <>
      <PageHead
        title="Players"
        note={`${formatNumber(total)} ${total === 1 ? "player" : "players"}${chips.length ? " match" : ""}`}
      >
        <ColumnPicker filters={filters} />
        {!view && <SaveView query={playersQuery({ ...filters, page: 1 })} />}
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
        {views.map(({ id, label, href }) => (
          <Link
            key={id ?? label}
            href={href}
            aria-current={href === here ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {view?.id && (
        <p className="adm-note">
          Saved view, shared by all admins.{" "}
          <DeleteView id={view.id} name={view.label} />
        </p>
      )}

      <div className="adm-filters">
        <PlayerControls filters={filters} options={options} />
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
        <BulkSelect page={rows.map(({ id }) => id).join()}>
          <div className="adm-scroll">
            <table className="adm-table" data-cards>
              <caption className="sr-only">Players</caption>
              <thead>
                <tr>
                  <td data-select>
                    <span className="sr-only">Select</span>
                  </td>
                  <SortHeader
                    label="Player"
                    sort="login"
                    first="asc"
                    filters={filters}
                  />
                  {columns.map((column) => (
                    <SortHeader
                      key={column}
                      label={COLUMN_LABEL[column]}
                      {...COLUMN_SORT[column]}
                      number={NUMBER_COLUMNS.has(column)}
                      filters={filters}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((player) => (
                  <tr key={player.id}>
                    <td data-select>
                      {/* Admins can't be hidden, so there's nothing to select. */}
                      {!isAdminId(player.github_id) && (
                        <SelectPlayer id={player.id} login={player.login} />
                      )}
                    </td>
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
                    {columns.map((column) => (
                      <td
                        key={column}
                        data-label={COLUMN_LABEL[column]}
                        data-number={NUMBER_COLUMNS.has(column) || undefined}
                      >
                        {cell[column](player)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BulkSelect>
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
