import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import WrappedExperience from "@/components/WrappedExperience";
import WrappedLanding from "@/components/wrapped/WrappedLanding";
import WrappedSignInRedirect from "@/components/wrapped/WrappedSignInRedirect";
import { resolveRecapYear, wrappedSignInHref } from "@/content/wrapped";
import { authOptions } from "@/lib/auth";
import { pageOpenGraph } from "@/lib/seo/metadata";
import { getServerSession } from "@/lib/server-session";

type WrappedPageProps = {
  searchParams: Promise<{ year?: string | string[] }>;
};

export async function generateMetadata({
  searchParams,
}: WrappedPageProps): Promise<Metadata> {
  const { year: requestedYear } = await searchParams;
  const year = resolveRecapYear(requestedYear);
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

export default async function WrappedPage({ searchParams }: WrappedPageProps) {
  const [{ year: requestedYear }, session] = await Promise.all([
    searchParams,
    getServerSession(authOptions),
  ]);
  const year = resolveRecapYear(requestedYear);

  // Signed out: straight to sign-in, then back here. The landing is still
  // rendered underneath for crawlers and link previews; a server redirect
  // would hand them the sign-in page's title and image instead.
  if (!session || session.error === "TokenRevoked") {
    const t = await getTranslations("wrapped");
    return (
      <>
        <WrappedSignInRedirect
          href={wrappedSignInHref(year)}
          label={t("header.title")}
        />
        <WrappedLanding year={year} />
      </>
    );
  }

  return <WrappedExperience />;
}
