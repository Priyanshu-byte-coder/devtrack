"use client";

import ActionDialog from "./ActionDialog";
import { callAdmin } from "./api";

const COPY = {
  hide: {
    verb: "Hide",
    button: "Hide from leaderboard",
    effects: [
      "They leave every leaderboard and can't opt back in.",
      "It stays that way if they delete their DevTrack account and sign up again with the same GitHub account.",
      "Their account, dashboard and data stay as they are.",
      "You can undo this at any time.",
    ],
    hint: "They can read it in their data export.",
    done: "hidden from the leaderboard",
  },
  restore: {
    verb: "Restore",
    button: "Restore to leaderboard",
    effects: [
      "They can appear on leaderboards again.",
      "If they had opted out themselves, before or while hidden, they stay off until they opt in.",
    ],
    hint: undefined,
    done: "restored",
  },
};

/** Hides or restores players, after asking why. Several change together. */
export default function ModerateButton({
  action,
  players,
  onDone,
}: {
  action: "hide" | "restore";
  players: readonly { id: string; login: string }[];
  onDone?: () => void;
}) {
  const { verb, button, effects, hint, done } = COPY[action];
  const many = players.length > 1;
  const who = many ? `${players.length} players` : players[0].login;
  return (
    <ActionDialog
      label={many ? verb : button}
      name={`${button}: ${who}`}
      danger={action === "hide"}
      title={`${verb} ${who}?`}
      effects={effects}
      field={{ label: "Reason, for the admin log", hint, required: true }}
      submit={many ? `${verb} ${who}` : button}
      send={(reason) =>
        many
          ? callAdmin("/api/admin/players/bulk", "POST", {
              action,
              ids: players.map(({ id }) => id),
              reason,
            })
          : callAdmin(
              `/api/admin/players/${encodeURIComponent(players[0].id)}/${action}`,
              "POST",
              { reason }
            )
      }
      done={(answer) => {
        if (!many) return `Player ${done}`;
        // Another admin may have changed some of them a moment ago.
        const changed = (answer as { changed?: number } | null)?.changed;
        return changed !== undefined && changed < players.length
          ? `${changed} of ${who} ${done}. The rest already were.`
          : `${who} ${done}`;
      }}
      onDone={onDone}
    >
      {many && (
        <p className="adm-names">
          {players.map(({ login }) => login).join(", ")}
        </p>
      )}
    </ActionDialog>
  );
}
