import { ArrowDown, ArrowUp } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import { redirect } from "next/navigation";
import { Fragment } from "react";
import ExportButton from "@/components/admin/ExportButton";
import ScrollBox from "@/components/admin/ScrollBox";
import { Empty, PageHead, Pager } from "@/components/admin/ui";
import Link from "@/components/Link";
import { listPlaceOptions, listPlaces } from "@/lib/admin/data";
import {
  lastPage,
  PAGE_SIZE,
  parsePlaces,
  placePlayersHref,
  placesHref,
  type PlacesFilters,
  type RawParams,
} from "@/lib/admin/filters";
import { formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import type { PlaceKind } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Places" };

const KINDS: { kind: PlaceKind; label: string; one: string }[] = [
  { kind: "country", label: "Countries", one: "Country" },
  { kind: "region", label: "States", one: "State" },
  { kind: "city", label: "Cities", one: "City" },
  { kind: "college", label: "Colleges", one: "College" },
];

const NUMBERS: { label: string; sort: PlacesFilters["sort"] }[] = [
  { label: "Players", sort: "players" },
  { label: "Listed", sort: "listed" },
  { label: "New in 30 days", sort: "new" },
  { label: "Average score", sort: "score" },
];

function SortLink({
  label,
  sort,
  filters,
}: {
  label: string;
  sort: PlacesFilters["sort"];
  filters: PlacesFilters;
}) {
  const active = filters.sort === sort;
  const Arrow = filters.dir === "asc" ? ArrowUp : ArrowDown;
  const first = sort === "name" ? "asc" : "desc";
  const dir = active ? (filters.dir === "asc" ? "desc" : "asc") : first;
  return (
    <Link scroll={false} href={placesHref({ ...filters, sort, dir, page: 1 })}>
      {label}
      {active && <Arrow aria-hidden="true" />}
    </Link>
  );
}

const ariaSort = (filters: PlacesFilters, sort: PlacesFilters["sort"]) =>
  filters.sort !== sort
    ? undefined
    : filters.dir === "asc"
      ? "ascending"
      : "descending";

export default async function PlacesPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const filters = parsePlaces(await searchParams);
  const { kind } = filters;
  const [{ total, rows }, options] = await Promise.all([
    listPlaces(filters),
    listPlaceOptions(),
  ]);
  if (rows.length === 0 && total > 0)
    redirect(placesHref({ ...filters, page: lastPage(total) }));
  const { label: title, one } = KINDS.find((k) => k.kind === kind)!;
  const filtered = Boolean(filters.q || filters.country);
  // Countries are stored as codes, and searched by them.
  const searchable = kind !== "country";

  return (
    <>
      <PageHead
        title="Places"
        note="Everyone with a place, on the board or not. It is guessed from their GitHub profile unless they set it."
      >
        {total > 0 && (
          <ExportButton
            href={placesHref({ ...filters, page: 1 }).replace(
              "/admin/places",
              "/api/admin/export/places"
            )}
          />
        )}
      </PageHead>
      <nav className="adm-tabs" aria-label="Kind of place">
        {KINDS.map((tab) => (
          <Link
            key={tab.kind}
            href={placesHref({ kind: tab.kind, country: filters.country })}
            aria-current={tab.kind === kind ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {searchable && (
        <Form
          // Starts again from the URL when that changes.
          key={placesHref(filters)}
          action="/admin/places"
          scroll={false}
          className="adm-controls"
          role="search"
        >
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="sort" value={filters.sort} />
          <input type="hidden" name="dir" value={filters.dir} />
          <input
            className="adm-input"
            type="search"
            name="q"
            maxLength={80}
            defaultValue={filters.q}
            placeholder={`Search ${title.toLowerCase()}`}
            aria-label={`Search ${title.toLowerCase()}`}
          />
          <select
            className="adm-input"
            name="country"
            aria-label="Country"
            defaultValue={filters.country ?? ""}
          >
            <option value="">Any country</option>
            {options.countries.map(({ country, players }) => (
              <option key={country} value={country}>
                {countryName(country)} ({players})
              </option>
            ))}
          </select>
          <button type="submit" className="adm-btn">
            Search
          </button>
          {filtered && (
            <Link className="adm-link" href={placesHref({ kind })}>
              Clear
            </Link>
          )}
        </Form>
      )}

      {rows.length === 0 ? (
        <Empty>
          {filtered
            ? "No place matches. Clear the search to see all."
            : "No player has one yet."}
        </Empty>
      ) : (
        <ScrollBox top={placesHref(filters)}>
          <table className="adm-table" data-cards>
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  aria-sort={
                    kind === "country" ? undefined : ariaSort(filters, "name")
                  }
                >
                  {/* Countries are stored as codes: DE, not Germany. */}
                  {kind === "country" ? (
                    one
                  ) : (
                    <SortLink label={one} sort="name" filters={filters} />
                  )}
                </th>
                {kind === "city" && <th scope="col">State</th>}
                {(kind === "region" || kind === "city") && (
                  <th scope="col">Country</th>
                )}
                {NUMBERS.map(({ label, sort }) => (
                  <Fragment key={sort}>
                    {sort === "score" && (
                      <th scope="col" data-number>
                        30 days before
                      </th>
                    )}
                    <th
                      scope="col"
                      data-number
                      aria-sort={ariaSort(filters, sort)}
                    >
                      <SortLink label={label} sort={sort} filters={filters} />
                    </th>
                  </Fragment>
                ))}
                <th scope="col">Top player</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((place) => (
                <tr key={`${place.country} ${place.region} ${place.key}`}>
                  <th scope="row">
                    <Link
                      className="adm-link"
                      href={placePlayersHref(kind, place)}
                    >
                      {kind === "country"
                        ? countryName(place.name)
                        : place.name}
                    </Link>
                  </th>
                  {kind === "city" && (
                    <td data-label="State">{place.region ?? "–"}</td>
                  )}
                  {(kind === "region" || kind === "city") && (
                    <td data-label="Country">
                      {place.country ? countryName(place.country) : "–"}
                    </td>
                  )}
                  <td data-label="Players" data-number>
                    {formatNumber(place.players)}
                  </td>
                  <td data-label="Listed" data-number>
                    {formatNumber(place.listed)}
                  </td>
                  <td data-label="New in 30 days" data-number>
                    {formatNumber(place.new_30)}
                  </td>
                  <td data-label="30 days before" data-number>
                    {formatNumber(place.previous_30)}
                  </td>
                  <td data-label="Average score" data-number>
                    {formatNumber(place.average_score)}
                  </td>
                  <td data-label="Top player">
                    {place.top ? (
                      <Link
                        className="adm-link"
                        href={`/admin/players/${encodeURIComponent(place.top.id)}`}
                      >
                        {place.top.login}
                      </Link>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      )}
      <Pager
        page={filters.page}
        pageSize={PAGE_SIZE}
        total={total}
        href={(page) => placesHref({ ...filters, page })}
      />
    </>
  );
}
