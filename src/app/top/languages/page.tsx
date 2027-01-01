import type { Metadata } from "next";
import PickScreen from "@/components/top/PickScreen";
import { LanguageWall } from "@/components/top/Walls";
import { TOP_LANGUAGES } from "@/lib/top-developers";
import { pageOpenGraph } from "@/lib/seo/metadata";

const TITLE = "Most followed GitHub developers by language";
const DESCRIPTION =
  "Pick JavaScript, TypeScript, Python, Go, Rust or another language to see its most-followed GitHub developers, with their streaks, contributions and tier.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/top/languages" },
  openGraph: pageOpenGraph({
    title: TITLE,
    description: DESCRIPTION,
    url: "/top/languages",
  }),
};

export default function TopLanguagesPage() {
  return (
    <PickScreen
      title="Pick a language"
      crumb="Languages"
      path="/top/languages"
      description={DESCRIPTION}
      items={TOP_LANGUAGES.map((l) => ({
        name: `Most followed ${l.name} developers`,
        path: `/top/${l.slug}`,
      }))}
    >
      <LanguageWall fill languages={TOP_LANGUAGES} />
    </PickScreen>
  );
}
