import type { Metadata } from "next";
import LeaderboardPage from "@/app/leaderboard/page";
import { pageOpenGraph } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: "Places Leaderboard: Top Countries, States, Cities and Colleges",
  description:
    "Countries, states, cities and colleges ranked by their best five DevTrack players combined.",
  alternates: { canonical: "/leaderboard/places" },
  openGraph: pageOpenGraph({
    title: "Places leaderboard · DevTrack",
    description: "Which college, city, state and country codes the most?",
    url: "/leaderboard/places",
  }),
};

/** The leaderboard's Places board, at its own address for the menu. */
export default async function PlacesLeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <LeaderboardPage
      searchParams={Promise.resolve({ ...params, board: "places" })}
    />
  );
}
