import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import ArcadeLanding from "@/components/landing/arcade/ArcadeLanding";
import { fetchLandingBoard } from "@/lib/landing-board";
import { fetchRepoStats } from "@/lib/repo-stats";
import {
  JsonLd,
  siteJsonLd,
  softwareApplicationJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  // Title and description fill in from the layout's defaults.
  openGraph: pageOpenGraph({ url: "/" }),
};

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  if (session) {
    redirect("/dashboard");
  }

  // Not awaited: the page streams straight away and these fill in.
  return (
    <>
      <JsonLd data={[...siteJsonLd(), softwareApplicationJsonLd()]} />
      <ArcadeLanding repoStats={fetchRepoStats()} board={fetchLandingBoard()} />
    </>
  );
}
