import {
  AlertTriangle,
  Check,
  CircleDashed,
  LoaderCircle,
  OctagonX,
} from "lucide-react";
import type { Metadata } from "next";
import { PageHead, Panel } from "@/components/admin/ui";
import { listJobs, listSavedBoards } from "@/lib/admin/data";
import {
  formatDay,
  formatNumber,
  formatTime,
  timeAgo,
} from "@/lib/admin/format";
import { JOB_STATE_LABEL, jobStates, type JobState } from "@/lib/admin/jobs";
import { requireAdminPage } from "@/lib/admin/require-admin";

export const metadata: Metadata = { title: "Jobs" };

const ICON = {
  ok: Check,
  running: LoaderCircle,
  unfinished: CircleDashed,
  failed: OctagonX,
  late: AlertTriangle,
  never: AlertTriangle,
} satisfies Record<JobState, unknown>;

const BOARD = { all: "All time", month: "Season", week: "This week" };

const When = ({ at }: { at: string | null }) =>
  at ? <span title={formatTime(at)}>{timeAgo(at)}</span> : <>–</>;

export default async function JobsPage() {
  await requireAdminPage();
  const [rows, boards] = await Promise.all([listJobs(), listSavedBoards()]);
  const savedOn = rows.find((row) => row.saved_on)?.saved_on;

  return (
    <>
      <PageHead title="Jobs" />
      <Panel
        title="Scheduled jobs"
        note="Unfinished means the next run carries on, which is normal. The weekly email, Discord reminders and the sponsor sync don't record their runs here: see the Scheduled jobs workflow on GitHub."
      >
        <div className="adm-scroll">
          <table className="adm-table" data-cards>
            <caption className="sr-only">Scheduled jobs</caption>
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">State</th>
                <th scope="col">Last run</th>
                <th scope="col">Last finished</th>
                <th scope="col">Schedule</th>
                <th scope="col">What it does</th>
              </tr>
            </thead>
            <tbody>
              {jobStates(rows).map((job) => {
                const Icon = ICON[job.state];
                return (
                  <tr key={job.name}>
                    <th scope="row">{job.label}</th>
                    <td data-label="State">
                      <span className="adm-tag" data-status={job.state}>
                        <Icon aria-hidden="true" />
                        {JOB_STATE_LABEL[job.state]}
                      </span>
                    </td>
                    <td data-label="Last run">
                      <When at={job.updatedAt} />
                    </td>
                    <td data-label="Last finished">
                      {job.updatedAt && !job.succeededAt ? (
                        "Not recorded yet"
                      ) : (
                        <When at={job.succeededAt} />
                      )}
                    </td>
                    <td data-label="Schedule">{job.schedule}</td>
                    <td data-label="What it does" data-wrap>
                      {job.does}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Saved leaderboards"
        note={`What visitors see now. Daily ranks were last saved ${savedOn ? `on ${formatDay(savedOn)}` : "never"}.`}
      >
        <div className="adm-scroll">
          <table className="adm-table" data-cards>
            <caption className="sr-only">Saved leaderboards</caption>
            <thead>
              <tr>
                <th scope="col">Board</th>
                <th scope="col">State</th>
                <th scope="col">Built</th>
                <th scope="col" data-number>
                  Players
                </th>
              </tr>
            </thead>
            <tbody>
              {boards.map((board) => (
                <tr key={board.period}>
                  <th scope="row">{BOARD[board.period]}</th>
                  <td data-label="State">
                    {!board.generatedAt
                      ? "Not saved"
                      : board.outdated
                        ? "Waiting for a rebuild"
                        : "Saved"}
                  </td>
                  <td data-label="Built">
                    <When at={board.generatedAt} />
                  </td>
                  <td data-label="Players" data-number>
                    {formatNumber(board.players)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
