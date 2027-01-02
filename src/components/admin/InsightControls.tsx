"use client";

import { insightsHref, type InsightFilters } from "@/lib/admin/filters";
import type { PlaceOptions } from "@/lib/admin/types";
import PlacePicker from "./PlacePicker";
import { useFilters } from "./use-filters";

/** The place every graph on the Insights page is about. */
export default function InsightControls({
  filters,
  options,
}: {
  filters: InsightFilters;
  options: PlaceOptions;
}) {
  const { shown, pending, go } = useFilters(filters, insightsHref);
  return (
    <div className="adm-controls" aria-busy={pending}>
      <PlacePicker value={shown} options={options} onChange={go} />
      {pending && <span role="status">Loading</span>}
    </div>
  );
}
