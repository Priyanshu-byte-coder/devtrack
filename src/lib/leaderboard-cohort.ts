/**
 * The world and place boards share this capped cohort. The ID breaks ties
 * when multiple accounts have the same creation timestamp.
 */
export const MAX_LEADERBOARD_PLAYERS = 1000;
export const LEADERBOARD_COHORT_ORDER = ["created_at", "id"] as const;
