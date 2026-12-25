import type { AppLocale } from "@/i18n/config";

/** Settings row returned by the user settings API. */
export interface UserSettings {
  webhook_url?: string | null;
  id: string;
  github_login: string;
  bio: string;
  is_public: boolean;
  public_since?: string | null;
  show_weekly_goals?: boolean;
  public_widgets?: string[];
  leaderboard_opt_in: boolean;
  weekly_digest_opt_in: boolean;
  discord_webhook_url?: string;
  timezone?: string;
  pinned_repos?: string[];
  discord_muted_until?: string | null;
  preferred_locale?: AppLocale;
}

/** A secondary GitHub account linked to the signed-in user. */
export interface LinkedAccount {
  id: string;
  githubId: string;
  githubLogin: string;
  addedAt: string;
}
