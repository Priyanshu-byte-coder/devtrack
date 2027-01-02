"use client";

import Link from "@/components/Link";
import {
  INSIGHT_RANGES,
  insightsHref,
  type InsightFilters,
} from "@/lib/admin/filters";
import type { PlaceOptions } from "@/lib/admin/types";
import PlacePicker from "./PlacePicker";
import { useFilters } from "./use-filters";

const merge = (filters: InsightFilters, change: Partial<InsightFilters>) => ({
  ...filters,
  ...change,
});

/** The period and the place every graph on the Insights page is about. */
export default function InsightControls({
  filters,
  options,
}: {
  filters: InsightFilters;
  options: PlaceOptions;
}) {
  const { wanted, pending, go } = useFilters(filters, {
    hrefFor: insightsHref,
    merge,
  });
  return (
    <>
      <nav className="adm-tabs" aria-label="Period">
        {INSIGHT_RANGES.map(({ days, label }) => (
          <Link
            key={days}
            href={insightsHref({ ...wanted, days })}
            aria-current={days === wanted.days ? "page" : undefined}
            onNavigate={(event) => {
              event.preventDefault();
              go({ days });
            }}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="adm-controls" aria-busy={pending}>
        <PlacePicker value={wanted} options={options} onChange={go} />
        {pending && <span role="status">Loading</span>}
      </div>
    </>
  );
}
