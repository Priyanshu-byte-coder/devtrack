import type { Metadata } from "next";
import ApiDocsClient from "@/components/ApiDocsClient";
import { DocFrame } from "@/components/doc/DocPage";
import { pageOpenGraph } from "@/lib/seo/metadata";

const DESCRIPTION =
  "Reference for the DevTrack API: README badges, the leaderboard, GitHub metrics, goals and more, with an interactive explorer built from the OpenAPI spec.";

// A client page can't export metadata, so this page used to show the home
// page's title and description, with no canonical.
export const metadata: Metadata = {
  title: "API docs",
  description: DESCRIPTION,
  alternates: { canonical: "/api-docs" },
  openGraph: pageOpenGraph({
    title: "DevTrack API docs",
    description: DESCRIPTION,
    url: "/api-docs",
  }),
};

export default function ApiDocsPage() {
  return (
    <DocFrame
      title="DevTrack API Docs"
      intro="Interactive documentation for all DevTrack API endpoints."
      color="var(--c-blue)"
      art={[
        "...####......####...",
        "..######....######..",
        "..###..........###..",
        "..###..........###..",
        "..###..........###..",
        "..###..........###..",
        "#####..oo..oo..#####",
        "####...oo..oo...####",
        "#####..........#####",
        "..###..oo..oo..###..",
        "..###...oooo...###..",
        "..###..........###..",
        "..######....######..",
        "...####......####...",
      ]}
    >
      <ApiDocsClient />
    </DocFrame>
  );
}
