import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ActionTable from "@/components/admin/ActionTable";
import { RankChart } from "@/components/admin/charts";
import CheckButton from "@/components/admin/CheckButton";
import ModerateButton from "@/components/admin/ModerateButton";
import {
  Avatar,
  Empty,
  PageHead,
  Panel,
  StatusTag,
  TierTag,
} from "@/components/admin/ui";
import Link from "@/components/Link";
import { isAdminId } from "@/lib/admin/access";
import { getPlayer } from "@/lib/admin/data";
import { compareHref } from "@/lib/admin/filters";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { FLAG_TEXT } from "@/lib/admin/types";
import { countryName } from "@/lib/places";

export const metadata: Metadata = { title: "Player" };

const yesNo = (value: boolean) => (value ? "Yes" : "No");

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdminPage();
  // Route params arrive percent-encoded.
  const id = decodeURIComponent((await params).id);
  const player = await getPlayer(id);
  if (!player) notFound();

  const admin = isAdminId(player.github_id);
  const stats = [
    ["Rank", formatNumber(player.rank)],
    ["Score", formatNumber(player.score)],
    ["Commits", formatNumber(player.commits)],
    ["Active days", formatNumber(player.active_days)],
    ["Commits / active day", formatNumber(player.commits_per_day)],
    ["Pull requests", formatNumber(player.prs)],
    ["Reviews", formatNumber(player.reviews)],
    ["Streak", formatNumber(player.streak)],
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
            checked={player.checked}
          />
        )}
        {admin ? (
          <p className="adm-note">Admins can&apos;t be hidden.</p>
        ) : (
          <ModerateButton
            // A new dialog once the action has flipped.
            key={player.status}
            action={player.status === "hidden" ? "restore" : "hide"}
            players={[{ id: player.id, login: player.login }]}
          />
        )}
      </PageHead>

      {player.block && (
        <div className="adm-callout" data-status="hidden">
          <b>Hidden since {formatDay(player.block.created_at)}</b>
          <p>{player.block.reason}</p>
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
              {!player.checked && ", but the numbers have changed since"}.
              {player.review.note && ` Note: ${player.review.note}`}
            </p>
          ) : (
            <p>A flag is a hint. Check their GitHub activity before you act.</p>
          )}
        </div>
      )}

      <dl className="adm-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="adm-note">
        {player.stats_on
          ? `All-time board, as saved on ${formatDay(player.stats_on)}.`
          : "No stats yet: this player hasn't been on a saved board."}
      </p>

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
            <dt>Repositories</dt>
            <dd>{formatNumber(player.repos)}</dd>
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
