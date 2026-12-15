import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import PageHeader from "@/components/shell/PageHeader";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { getLeagueBoard } from "@/lib/leagues";
import { RotateInviteButton } from "@/components/leagues/LeagueActions";

export const metadata: Metadata = { title: "Friend league" };

export default async function LeagueBoardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId || !session?.githubLogin) redirect("/");

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) notFound();

  const { id } = await params;
  const board = await getLeagueBoard(id, user.id);
  if (!board) notFound();

  return (
    <>
      <PageHeader
        title={board.league.name}
        description={`${board.memberCount} ${
          board.memberCount === 1 ? "member" : "members"
        } · ${board.entries.length} ranked`}
        actions={
          <Link
            href="/dashboard/leagues"
            className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors"
          >
            All leagues
          </Link>
        }
      />
      <div className="space-y-4">
        <div className="px-frame bg-[var(--card)] p-6">
          {board.entries.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card-muted)] p-4 text-sm text-[var(--muted-foreground)]">
              No ranked members yet. Members appear here once they are on the
              public leaderboard (opted in and within the ranked set).
            </p>
          ) : (
            <ol className="space-y-2">
              {board.entries.map((entry, index) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-sm"
                >
                  <span className="w-8 font-pixel text-[var(--card-foreground)]">
                    #{entry.rankV2 ?? index + 1}
                  </span>
                  <Link
                    href={entry.profileUrl}
                    className="font-semibold text-[var(--card-foreground)] hover:text-[var(--accent)]"
                  >
                    {entry.username}
                  </Link>
                  {entry.tier ? (
                    <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                      {entry.tier}
                    </span>
                  ) : null}
                  <span className="ml-auto text-[var(--muted-foreground)]">
                    {entry.scoreV2 ?? entry.score} pts · {entry.commits} commits
                    · {entry.prs} PRs · {entry.streak}-day streak
                  </span>
                </li>
              ))}
            </ol>
          )}
          {board.entries.length < board.memberCount ? (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">
              Showing {board.entries.length} of {board.memberCount} members —
              the rest are not on the ranked board yet.
            </p>
          ) : null}
        </div>

        {board.isOwner ? (
          <div className="px-frame bg-[var(--card)] p-6">
            <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
              Invite link
            </h2>
            <p className="mb-4 mt-1 text-sm text-[var(--muted-foreground)]">
              Rotating generates a new link and revokes the previous one
              immediately.
            </p>
            <RotateInviteButton leagueId={board.league.id} />
          </div>
        ) : null}
      </div>
    </>
  );
}
