import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ModerateButton from "@/components/admin/ModerateButton";
import { Avatar, PageHead, Pager } from "@/components/admin/ui";
import Link from "@/components/Link";
import { isAdminId } from "@/lib/admin/access";
import { listPlayers } from "@/lib/admin/data";
import {
  lastPage,
  PAGE_SIZE,
  parseFilters,
  type RawParams,
} from "@/lib/admin/filters";
import { formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { FLAG_TEXT } from "@/lib/admin/types";

export const metadata: Metadata = { title: "Review" };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const { page } = parseFilters({ page: (await searchParams).page });
  const { rows, total } = await listPlayers({
    flagged: true,
    status: "listed",
    sort: "rate",
    dir: "desc",
    page,
  });
  if (rows.length === 0 && total > 0)
    redirect(`/admin/review?page=${lastPage(total)}`);

  return (
    <>
      <PageHead
        title="Review"
        note="Listed players with unusual numbers, most commits per active day first. Numbers are for the last 30 days unless they say otherwise. A flag is a hint: check GitHub before you hide anyone."
      />
      {rows.length === 0 ? (
        <p className="adm-clear">
          <CircleCheck aria-hidden="true" />
          Nothing to review.
        </p>
      ) : (
        <ul className="adm-review">
          {rows.map((player) => (
            <li key={player.id} className="adm-panel">
              <h2>
                <Link
                  className="adm-player"
                  href={`/admin/players/${encodeURIComponent(player.id)}`}
                >
                  <Avatar id={player.github_id} size={32} />
                  {player.login}
                </Link>
              </h2>
              <ul className="adm-reasons">
                {player.flags.map((flag) => (
                  <li key={flag}>{FLAG_TEXT[flag].rule}</li>
                ))}
              </ul>
              <dl className="adm-facts" data-row>
                <dt>Rank</dt>
                <dd>{formatNumber(player.rank)}</dd>
                <dt>Commits</dt>
                <dd>{formatNumber(player.commits_30d)}</dd>
                <dt>Per active day</dt>
                <dd>{formatNumber(player.commits_per_day)}</dd>
                <dt>Active days</dt>
                <dd>{formatNumber(player.active_days_30d)}</dd>
                <dt>PRs</dt>
                <dd>{formatNumber(player.prs_30d)}</dd>
                <dt>Reviews</dt>
                <dd>{formatNumber(player.reviews_30d)}</dd>
                <dt>All-time commits</dt>
                <dd>{formatNumber(player.commits)}</dd>
              </dl>
              <div className="adm-review__end">
                <a
                  className="adm-btn"
                  href={`https://github.com/${encodeURIComponent(player.login)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Check on GitHub
                </a>
                {!isAdminId(player.github_id) && (
                  <ModerateButton
                    action="hide"
                    id={player.id}
                    login={player.login}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        href={(to) => `/admin/review?page=${to}`}
      />
    </>
  );
}
