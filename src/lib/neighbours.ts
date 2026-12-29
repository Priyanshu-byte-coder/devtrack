import type { RankedEntry } from "@/lib/gamification/ranking";

export interface Neighbour {
  rank: number;
  username: string;
  score: number;
  /** The player whose street this is. */
  you: boolean;
}

/** Buildings on a street. */
const STREET = 5;

/**
 * A player with the ranks on either side of them, best first: two each way,
 * or more on one side at the ends of the board. Null when they aren't on it.
 * `guest` adds someone who hasn't joined, at the rank they would have.
 */
export function neighboursOf(
  ranked: Array<Pick<RankedEntry, "username" | "scoreV2">>,
  login: string,
  guest?: { rank: number; scoreV2: number }
): Neighbour[] | null {
  const me = login.toLowerCase();
  const board = ranked.map(({ username, scoreV2 }) => ({ username, scoreV2 }));
  let index = board.findIndex((entry) => entry.username.toLowerCase() === me);
  if (index < 0) {
    if (!guest) return null;
    index = Math.min(guest.rank - 1, board.length);
    // Joining moves everyone's score a little, and these are the scores from
    // before: keep the guest's between the two they'd stand between.
    const scoreV2 = Math.min(
      board[index - 1]?.scoreV2 ?? Infinity,
      Math.max(board[index]?.scoreV2 ?? 0, guest.scoreV2)
    );
    board.splice(index, 0, { username: login, scoreV2 });
  }
  const from = Math.max(0, Math.min(index - 2, board.length - STREET));
  return board.slice(from, from + STREET).map((entry, i) => ({
    rank: from + i + 1,
    username: entry.username,
    score: Math.round(entry.scoreV2),
    you: from + i === index,
  }));
}
