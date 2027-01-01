import type { Metadata } from "next";
import PickScreen from "@/components/top/PickScreen";
import { FlagWall } from "@/components/top/Walls";
import { TOP_COUNTRIES } from "@/lib/top-developers";
import { pageOpenGraph } from "@/lib/seo/metadata";

const TITLE = "Most followed GitHub developers by country";
const DESCRIPTION =
  "Pick India, the United States, Germany, Brazil or another country to see its most-followed GitHub developers, with their streaks, contributions and tier.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/top/countries" },
  openGraph: pageOpenGraph({
    title: TITLE,
    description: DESCRIPTION,
    url: "/top/countries",
  }),
};

export default function TopCountriesPage() {
  return (
    <PickScreen
      title="Pick a country"
      crumb="Countries"
      path="/top/countries"
      description={DESCRIPTION}
      items={TOP_COUNTRIES.map((c) => ({
        name: `Most followed developers in ${c.name}`,
        path: `/top/country/${c.slug}`,
      }))}
    >
      <FlagWall fill countries={TOP_COUNTRIES} />
    </PickScreen>
  );
}
