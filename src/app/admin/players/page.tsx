import { ArrowDown, ArrowUp } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import BulkSelect, { SelectPlayer } from "@/components/admin/BulkSelect";
import ExportButton from "@/components/admin/ExportButton";
import { whyLocked } from "@/components/admin/locked";
import PlayerControls from "@/components/admin/PlayerControls";
import PlayerFilterState, {
  FilterLink,
} from "@/components/admin/PlayerFilterState";
import ScrollBox from "@/components/admin/ScrollBox";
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
import {
  EXPORT_LIMIT,
  listPlaceOptions,
  listPlayers,
  listViews,
} from "@/lib/admin/data";
import {
  COLUMN_LABEL,
  columnSort,
  DEFAULT_COLUMNS,
  lastPage,
  PAGE_SIZE,
  parseFilters,
  playersHref,
  PRESETS,
  readParams,
  SORT_BY,
  type Column,
  type PlayerFilters,
  type RawParams,
  type Sort,
} from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import type { AdminPlayer } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Players" };

const NUMBER_COLUMNS: ReadonlySet<Column> = new Set<Column>([
  "rank",
  "score",
  "level",
  "commits",
  "rate",
  "prs",
  "reviews",
  "streak",
]);

/** These may take a second line before the table gets wider than the page. */
const WORD_COLUMNS: ReadonlySet<Column> = new Set<Column>([
  "country",
  "region",
  "city",
  "college",
  "source",
]);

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
  source: (p) => p.source ?? "–",
  joined: (p) => formatDay(p.joined_at),
};

function SortHeader({
  label,
  sort,
  number,
  filters,
}: {
  label: string;
  sort?: Sort;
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
        <FilterLink change={{ sort, dir: active ? flip : SORT_BY[sort].first }}>
          {label}
          {active && <Arrow aria-hidden="true" />}
        </FilterLink>
      ) : (
        label
      )}
    </th>
  );
}

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  const viewer = await requireAdminPage();
  const filters = parseFilters(await searchParams);
  const [{ total, rows, sources }, options, saved] = await Promise.all([
    listPlayers(filters),
    listPlaceOptions(),
    listViews(),
  ]);
  if (rows.length === 0 && total > 0)
    redirect(playersHref({ ...filters, page: lastPage(total) }));
  const columns = filters.columns ?? DEFAULT_COLUMNS;
  const here = playersHref({ ...filters, page: 1 });
  const {
    sort: _sort,
    dir: _dir,
    page,
    columns: _columns,
    ...picked
  } = filters;
  const filtered = Object.keys(picked).length > 0;
  const views = [
    ...PRESETS.map((view) => ({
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
        <ColumnPicker />
        {!view && <SaveView />}
        {total > 0 && (
          <ExportButton
            href={here.replace("/admin/players", "/api/admin/export")}
          />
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
        <div className="adm-note">
          Saved view, shared by all admins.{" "}
          <DeleteView id={view.id} name={view.label} />
        </div>
      )}

      <PlayerControls options={options} sources={sources} />

      {rows.length === 0 ? (
        <Empty>
          {filtered
            ? "No player matches these filters. Remove one to see more."
            : "No players yet."}
        </Empty>
      ) : (
        <BulkSelect
          page={rows.map(({ id, status }) => `${id} ${status}`).join()}
        >
          <ScrollBox top={playersHref(filters)}>
            <table className="adm-table" data-cards>
              <caption className="sr-only">Players</caption>
              <thead>
                <tr>
                  <td data-select>
                    <span className="sr-only">Select</span>
                  </td>
                  <SortHeader label="Player" sort="login" filters={filters} />
                  {columns.map((column) => (
                    <SortHeader
                      key={column}
                      label={COLUMN_LABEL[column]}
                      sort={columnSort(column)}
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
                      {!whyLocked(player, viewer.githubId) && (
                        <SelectPlayer
                          id={player.id}
                          login={player.login}
                          hidden={player.status === "hidden"}
                        />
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
                        data-words={WORD_COLUMNS.has(column) || undefined}
                      >
                        {cell[column](player)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        </BulkSelect>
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
