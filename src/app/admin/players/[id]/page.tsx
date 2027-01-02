import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ActionTable from "@/components/admin/ActionTable";
import { RankChart } from "@/components/admin/charts";
import CheckButton from "@/components/admin/CheckButton";
import ModerateButton from "@/components/admin/ModerateButton";
import { whyLocked } from "@/components/admin/locked";
import {
  Avatar,
  Empty,
  PageHead,
  Panel,
  StatusTag,
  TierTag,
} from "@/components/admin/ui";
import Link from "@/components/Link";
import { getPlayer } from "@/lib/admin/data";
import { compareHref, playersHref } from "@/lib/admin/filters";
import { daysAgo, formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { FLAG_TEXT } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Player" };

const yesNo = (value: boolean) => (value ? "Yes" : "No");

const Stats = ({ title, stats }: { title: string; stats: string[][] }) => (
  <section className="adm-group">
    <h2>{title}</h2>
    <dl className="adm-stats" data-five={stats.length === 5 || undefined}>
      {stats.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  </section>
);

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireAdminPage();
  // Route params arrive percent-encoded.
  const id = decodeURIComponent((await params).id);
  const player = await getPlayer(id);
  if (!player) notFound();

  const hidden = player.status === "hidden";
  const locked = whyLocked(player, viewer.githubId);
  const recent = [
    ["Commits", formatNumber(player.commits_30d)],
    ["Active days", formatNumber(player.active_days_30d)],
    ["Commits / active day", formatNumber(player.commits_per_day)],
    ["Pull requests", formatNumber(player.prs_30d)],
    ["Reviews", formatNumber(player.reviews_30d)],
  ];
  const allTime = [
    ["Rank", formatNumber(player.rank)],
    ["Score", formatNumber(player.score)],
    ["Commits", formatNumber(player.commits)],
    ["Pull requests", formatNumber(player.prs)],
    ["Reviews", formatNumber(player.reviews)],
    ["Repositories, last year", formatNumber(player.repos)],
    ["Streak", formatNumber(player.streak)],
    ["Active days, last year", formatNumber(player.active_days)],
  ];

  return (
    <>
      <p className="adm-crumb">
        <Link href="/admin/players">Players</Link>
      </p>
      <PageHead
        title={player.login}
        note={
          <>
            <Avatar id={player.github_id} size={28} />
            <StatusTag status={player.status} />
            <TierTag tier={player.tier} />
            <a
              href={`https://github.com/${encodeURIComponent(player.login)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="adm-link"
            >
              GitHub <ExternalLink aria-hidden="true" />
            </a>
            {player.is_public && (
              <Link
                href={`/u/${encodeURIComponent(player.login.toLowerCase())}`}
                className="adm-link"
              >
                Public profile
              </Link>
            )}
          </>
        }
      >
        <Link className="adm-btn" href={compareHref([player.id])}>
          Compare
        </Link>
        {player.flags.length > 0 && (
          <CheckButton
            id={player.id}
            login={player.login}
            flags={player.flags}
            checked={player.checked}
          />
        )}
        {locked ? (
          <p className="adm-note">{locked}</p>
        ) : (
          <ModerateButton
            // A new dialog once the action has flipped.
            key={player.status}
            action={hidden ? "restore" : "hide"}
            players={[{ id: player.id, login: player.login }]}
          />
        )}
      </PageHead>

      {player.block && (
        <div className="adm-callout" data-status="hidden">
          <b>Hidden since {formatDay(player.block.created_at)}</b>
          <p>{player.block.reason}</p>
          {Date.parse(player.block.created_at) <
            Date.parse(player.joined_at) && (
            <p>
              They deleted the account they had then and signed up again. The
              block belongs to their GitHub account, so it still counts.
            </p>
          )}
          {!player.block.was_opted_in && (
            <p>
              They had taken themselves off the leaderboard, so restoring them
              won&apos;t list them.
            </p>
          )}
        </div>
      )}
      {player.flags.length > 0 && (
        <div className="adm-callout" data-status="flagged">
          <b>Unusual numbers</b>
          <ul>
            {player.flags.map((flag) => (
              <li key={flag}>{FLAG_TEXT[flag].rule}</li>
            ))}
          </ul>
          {player.review ? (
            <p>
              Checked on {formatDay(player.review.created_at)}
              {!player.checked &&
                (daysAgo(player.review.created_at) >= 30
                  ? ", over 30 days ago, so it no longer counts"
                  : ", but the numbers have changed since")}
              .{player.review.note && ` Note: ${player.review.note}`}
            </p>
          ) : (
            <p>A flag is a hint. Check their GitHub activity before you act.</p>
          )}
        </div>
      )}

      {player.stats_on ? (
        <>
          <Stats title="Last 30 days" stats={recent} />
          <Stats title="All time" stats={allTime} />
          <p className="adm-note">
            As saved on {formatDay(player.stats_on)}. Flags and commits per
            active day only look at the last 30 days.
          </p>
        </>
      ) : (
        <p className="adm-note">
          No stats yet: this player hasn&apos;t been on a saved board.
        </p>
      )}

      <div className="adm-split">
        <Panel title="Rank" note="All-time board, last 90 days">
          {player.history.length > 0 ? (
            <RankChart data={player.history} />
          ) : (
            <Empty>No rank was saved in the last 90 days.</Empty>
          )}
        </Panel>
        <Panel title="Account">
          <dl className="adm-facts">
            <dt>Joined</dt>
            <dd>{formatDay(player.joined_at)}</dd>
            <dt>Came from</dt>
            <dd>{player.source ?? "Unknown"}</dd>
            {player.campaign && (
              <>
                <dt>Campaign</dt>
                <dd>{player.campaign}</dd>
              </>
            )}
            {player.via_login && (
              <>
                <dt>Through</dt>
                <dd>
                  <Link
                    href={playersHref({ q: player.via_login })}
                    className="adm-link"
                  >
                    {player.via_login}
                  </Link>
                </dd>
              </>
            )}
            <dt>GitHub id</dt>
            <dd>{player.github_id}</dd>
            <dt>Country</dt>
            <dd>{player.country ? countryName(player.country) : "Not set"}</dd>
            <dt>State</dt>
            <dd>{player.region ?? "Not set"}</dd>
            <dt>City</dt>
            <dd>{player.city ?? "Not set"}</dd>
            <dt>College</dt>
            <dd>{player.college ?? "Not set"}</dd>
            <dt>Public profile</dt>
            <dd>{yesNo(player.is_public)}</dd>
            <dt>Email on file</dt>
            <dd>{yesNo(player.has_email)}</dd>
            <dt>Sponsor</dt>
            <dd>{yesNo(player.is_sponsor)}</dd>
            <dt>Level</dt>
            <dd>{formatNumber(player.level)}</dd>
            <dt>XP</dt>
            <dd>{formatNumber(player.xp)}</dd>
          </dl>
        </Panel>
      </div>

      <Panel title="Admin history">
        {player.actions.length > 0 ? (
          <ActionTable actions={player.actions} />
        ) : (
          <Empty>No admin has changed anything about this player.</Empty>
        )}
      </Panel>
    </>
  );
}
