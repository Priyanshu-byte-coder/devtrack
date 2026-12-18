import type { Metadata } from "next";
import ApiDocsClient from "@/components/ApiDocsClient";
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
    <main className="min-h-screen bg-[var(--background)]">
      <div className="max-w-6xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-2 text-[var(--foreground)]">
          DevTrack API Docs
        </h1>
        <p className="text-[var(--muted-foreground)] mb-6">
          Interactive documentation for all DevTrack API endpoints.
        </p>
        <ApiDocsClient />
      </div>
    </main>
  );
}
