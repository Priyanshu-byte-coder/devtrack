import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/Link";
import PageHeader from "@/components/shell/PageHeader";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { getMyLeagues } from "@/lib/leagues";
import LeagueActions from "@/components/leagues/LeagueActions";

export const metadata: Metadata = { title: "Friend leagues" };

export default async function LeaguesPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId || !session?.githubLogin) redirect("/");

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) redirect("/");

  const { token } = await searchParams;
  const leagues = await getMyLeagues(user.id);

  return (
    <>
      <PageHeader
        title="Friend leagues"
        description="Private leaderboards for small groups. Rankings use the same scores as the global board."
      />
      <div className="space-y-4">
        {leagues.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card-muted)] p-4 text-sm text-[var(--muted-foreground)]">
            No leagues yet. Create one, or join with an invite link from a
            friend.
          </p>
        ) : (
          <div className="px-frame bg-[var(--card)] p-6">
            <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
              Your leagues
            </h2>
            <ul className="mt-4 space-y-2">
              {leagues.map((league) => (
                <li key={league.id}>
                  <Link
                    href={`/dashboard/leagues/${league.id}`}
                    className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-sm transition-colors hover:border-[var(--accent)]"
                  >
                    <span className="font-semibold text-[var(--card-foreground)]">
                      {league.name}
                    </span>
                    <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      {league.role}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <LeagueActions initialToken={token ?? ""} />
      </div>
    </>
  );
}
