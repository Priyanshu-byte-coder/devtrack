import type { Metadata } from "next";
import WrappedExperience from "@/components/WrappedExperience";
import WrappedLanding from "@/components/wrapped/WrappedLanding";
import { recapYear } from "@/content/wrapped";
import { authOptions } from "@/lib/auth";
import { pageOpenGraph } from "@/lib/seo/metadata";
import { getServerSession } from "@/lib/server-session";

export async function generateMetadata(): Promise<Metadata> {
  const year = recapYear();
  const title = `GitHub Wrapped ${year}: your year in code`;
  const description = `Your GitHub Wrapped for ${year}, free: commits, longest streak, top languages, merged PRs, busiest month and coding personality in one shareable recap.`;
  return {
    title,
    description,
    // Shared links carry ?year=; they are views of this one page.
    alternates: { canonical: "/wrapped" },
    // No image: the segment's opengraph-image draws the Wrapped card.
    openGraph: pageOpenGraph(
      { title: `${title} · DevTrack`, description, url: "/wrapped" },
      { image: false }
    ),
  };
}

export default async function WrappedPage() {
  const session = await getServerSession(authOptions);

  // Signed out: the public page. This used to redirect home, so the sitemap
  // entry, the footer link and every shared recap link led to the home page.
  if (!session || session.error === "TokenRevoked") {
    return <WrappedLanding year={recapYear()} />;
  }

  return <WrappedExperience />;
}
