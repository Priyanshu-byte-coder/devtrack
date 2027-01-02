import Link from "@/components/Link";
import { formatTime } from "@/lib/admin/format";
import type { AdminAction, AdminActionName } from "@/lib/admin/types";

export const ACTION_LABEL: Record<AdminActionName, string> = {
  hide: "Hid",
  restore: "Restored",
  export: "Exported",
  review: "Checked",
  unreview: "Put back on review",
  save_view: "Saved view",
  delete_view: "Deleted view",
};

/** `target` adds the player, for lists about more than one. */
export default function ActionTable({
  actions,
  target = false,
}: {
  actions: readonly AdminAction[];
  target?: boolean;
}) {
  return (
    <div className="adm-scroll">
      <table className="adm-table" data-cards>
        <caption className="sr-only">Admin actions, newest first</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Admin</th>
            <th scope="col">Action</th>
            {target && <th scope="col">Player</th>}
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {actions.map((action) => (
            <tr key={action.id}>
              <td data-label="When">{formatTime(action.created_at)}</td>
              <td data-label="Admin">{action.actor_login}</td>
              <td data-label="Action">{ACTION_LABEL[action.action]}</td>
              {target && (
                <td data-label="Player">
                  {action.target_id ? (
                    <Link
                      className="adm-link"
                      href={`/admin/players/${encodeURIComponent(action.target_id)}`}
                    >
                      {action.target_login}
                    </Link>
                  ) : (
                    "–"
                  )}
                </td>
              )}
              <td data-label="Reason" data-wrap>
                {action.reason}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
