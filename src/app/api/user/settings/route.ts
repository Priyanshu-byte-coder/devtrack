import { isValid, parseISO } from "date-fns";
import type { Database } from "@/types/supabase";
import { isSafeUrl } from "@/lib/ssrf-protection";
import { isValidDiscordWebhookUrl } from "@/lib/discord";
import { getServerSession } from "@/lib/server-session";
import { NextRequest, NextResponse, after } from "next/server";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  demoSettings,
  isLeaderboardDemo,
  saveDemoSettings,
} from "@/lib/leaderboard-demo";
import { encryptToken } from "@/lib/crypto";
import { validateTextInput } from "@/lib/sanitize";
import { addPlayerToBoards, clearLeaderboardCache } from "@/lib/leaderboard";
import { invalidatePublicProfile } from "@/lib/public-profile-tags";
import { MAX_PINNED_REPOS, isValidRepoFullName } from "@/lib/pinned-repos";
import { submitToIndexNow } from "@/lib/indexnow";
import { cacheGet, cacheSet, cacheDelete } from "@/lib/metrics-cache";
import {
  defaultLocale,
  isValidLocale,
  localeCookieMaxAge,
  localeCookieName,
} from "@/i18n/config";
import { logError } from "@/lib/error-handler";
export const dynamic = "force-dynamic";

/**
 * Whether an admin took this player off the leaderboard. Answers early, before
 * anything is saved. When the check fails the database still stores false, and
 * PATCH reads that back.
 */
async function isBlockedFromLeaderboard(githubId: string) {
  try {
    const { data, error } = await supabaseAdmin
      .from("leaderboard_blocks")
      .select("github_id")
      .eq("github_id", githubId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data !== null;
  } catch (err) {
    console.error("[settings] Failed to check leaderboard block:", err);
    return false;
  }
}

function leaderboardBlockedResponse() {
  return NextResponse.json(
    {
      error:
        "The DevTrack team has taken this account off the leaderboard. Contact us if you think this is a mistake.",
      code: "leaderboard_blocked",
    },
    { status: 403 }
  );
}

/**
 * A player who opts out while hidden stays out when an admin restores them.
 * Matches no row for everyone else.
 */
async function keepOptOutOnRestore(githubId: string) {
  try {
    const { error } = await supabaseAdmin
      .from("leaderboard_blocks")
      .update({ was_opted_in: false })
      .eq("github_id", githubId);
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error("[settings] Failed to update leaderboard block:", err);
  }
}

/** Notes that this member was here today. Never holds up or fails a request. */
function recordVisit(userId: string) {
  try {
    after(async () => {
      try {
        const { error } = await supabaseAdmin.rpc("record_activity_day", {
          p_user_id: userId,
        });
        if (error) throw new Error(error.message);
      } catch (err) {
        console.error("[settings] Failed to record activity:", err);
      }
    });
  } catch {
    // Outside a request scope (tests): nothing to record.
  }
}

function settingsResponse(body: Record<string, any>, status = 200) {
  const response = NextResponse.json(body, { status });
  const preferredLocale =
    typeof body.preferred_locale === "string" &&
    isValidLocale(body.preferred_locale)
      ? body.preferred_locale
      : defaultLocale;

  response.cookies.set(localeCookieName, preferredLocale, {
    maxAge: localeCookieMaxAge,
    path: "/",
    sameSite: "lax",
  });

  return response;
}

/** The written value when the key was sent (null included), else the stored one. */
function written<T>(
  updates: Record<string, unknown>,
  key: string,
  stored: T
): T {
  return key in updates ? (updates[key] as T) : stored;
}

const VALID_WIDGETS = [
  "streak",
  "contributions",
  "languages",
  "prs",
  "opensource",
] as const;
type WidgetKey = (typeof VALID_WIDGETS)[number];

function sanitizePublicWidgets(input: unknown): WidgetKey[] {
  if (!Array.isArray(input)) return ["streak", "contributions", "opensource"];
  return input.filter(
    (w): w is WidgetKey =>
      typeof w === "string" && (VALID_WIDGETS as readonly string[]).includes(w)
  );
}

function failedSettingsResult(userId: string, error: unknown) {
  return {
    data: { id: userId, github_login: "" },
    error,
    hasLeaderboardOptIn: false,
    hasPinnedRepos: false,
    hasWakatimeKey: false,
    hasWeeklyDigestOptIn: false,
    hasDiscordSettings: false,
    hasBio: false,
    hasWebhookUrl: false,
    hasDiscordMutedUntil: false,
    hasPublicWidgets: false,
    hasPreferredLocale: false,
    leaderboard_opt_in: false,
    weekly_digest_opt_in: false,
    pinned_repos: [] as string[],
    wakatime_api_key_encrypted: null,
    wakatime_api_key_iv: null,
    discord_webhook_url: null,
    timezone: "UTC",
    webhook_url: null,
    discord_muted_until: null,
    public_widgets: ["streak", "contributions", "opensource"] as WidgetKey[],
    preferred_locale: defaultLocale,
  };
}

async function fetchUserSettings(userId: string) {
  const res1 = await supabaseAdmin
    .from("users")
    .select(
      "id, github_login, bio, is_public, public_since, show_weekly_goals, leaderboard_opt_in, pinned_repos, wakatime_api_key_encrypted, wakatime_api_key_iv, weekly_digest_opt_in, discord_webhook_url, timezone, webhook_url, discord_muted_until, public_widgets, preferred_locale, seen_onboarding"
    )
    .eq("id", userId)
    .single();

  if (!res1.error) {
    return {
      data: res1.data as any,
      error: null,
      hasLeaderboardOptIn: true,
      hasPinnedRepos: true,
      hasWakatimeKey: true,
      hasWeeklyDigestOptIn: true,
      hasDiscordSettings: true,
      hasBio: true,
      hasWebhookUrl: true,
      hasDiscordMutedUntil: true,
      hasPublicWidgets: true,
      hasPreferredLocale: true,
      leaderboard_opt_in: (res1.data as any).leaderboard_opt_in ?? false,
      weekly_digest_opt_in: (res1.data as any).weekly_digest_opt_in ?? false,
      pinned_repos: (res1.data as any).pinned_repos || [],
      wakatime_api_key_encrypted:
        (res1.data as any).wakatime_api_key_encrypted || null,
      wakatime_api_key_iv: (res1.data as any).wakatime_api_key_iv || null,
      discord_webhook_url: (res1.data as any).discord_webhook_url || null,
      timezone: (res1.data as any).timezone || "UTC",
      webhook_url: (res1.data as any).webhook_url || null,
      discord_muted_until: (res1.data as any).discord_muted_until || null,
      public_widgets: sanitizePublicWidgets((res1.data as any).public_widgets),
      preferred_locale: (res1.data as any).preferred_locale || defaultLocale,
    };
  }

  if (res1.error.code !== "42703") {
    return failedSettingsResult(userId, res1.error);
  }

  const res2 = await supabaseAdmin
    .from("users")
    .select(
      "id, github_login, bio, is_public, public_since, show_weekly_goals, leaderboard_opt_in, pinned_repos, wakatime_api_key_encrypted, wakatime_api_key_iv, weekly_digest_opt_in, discord_webhook_url, timezone, webhook_url, discord_muted_until, preferred_locale"
    )
    .eq("id", userId)
    .single();

  if (!res2.error) {
    return {
      data: res2.data as any,
      error: null,
      hasLeaderboardOptIn: true,
      hasPinnedRepos: true,
      hasWakatimeKey: true,
      hasWeeklyDigestOptIn: true,
      hasDiscordSettings: true,
      hasBio: true,
      hasWebhookUrl: true,
      hasDiscordMutedUntil: true,
      hasPublicWidgets: false,
      hasPreferredLocale: true,
      leaderboard_opt_in: (res2.data as any).leaderboard_opt_in ?? false,
      weekly_digest_opt_in: (res2.data as any).weekly_digest_opt_in ?? false,
      pinned_repos: (res2.data as any).pinned_repos || [],
      wakatime_api_key_encrypted:
        (res2.data as any).wakatime_api_key_encrypted || null,
      wakatime_api_key_iv: (res2.data as any).wakatime_api_key_iv || null,
      discord_webhook_url: (res2.data as any).discord_webhook_url || null,
      timezone: (res2.data as any).timezone || "UTC",
      webhook_url: (res2.data as any).webhook_url || null,
      discord_muted_until: (res2.data as any).discord_muted_until || null,
      public_widgets: ["streak", "contributions", "opensource"] as WidgetKey[],
      preferred_locale: (res2.data as any).preferred_locale || defaultLocale,
    };
  }

  if (res2.error.code !== "42703") {
    return failedSettingsResult(userId, res2.error);
  }

  const res3 = await supabaseAdmin
    .from("users")
    .select(
      "id, github_login, is_public, public_since, show_weekly_goals, leaderboard_opt_in, pinned_repos, wakatime_api_key_encrypted, wakatime_api_key_iv, webhook_url"
    )
    .eq("id", userId)
    .single();

  if (!res3.error) {
    return {
      data: res3.data as any,
      error: null,
      hasLeaderboardOptIn: true,
      hasPinnedRepos: true,
      hasWakatimeKey: true,
      hasWeeklyDigestOptIn: false,
      hasDiscordSettings: false,
      hasBio: false,
      hasWebhookUrl: true,
      hasDiscordMutedUntil: false,
      hasPublicWidgets: false,
      hasPreferredLocale: false,
      leaderboard_opt_in: (res3.data as any).leaderboard_opt_in ?? false,
      weekly_digest_opt_in: false,
      pinned_repos: (res3.data as any).pinned_repos || [],
      wakatime_api_key_encrypted:
        (res3.data as any).wakatime_api_key_encrypted || null,
      wakatime_api_key_iv: (res3.data as any).wakatime_api_key_iv || null,
      discord_webhook_url: null,
      timezone: "UTC",
      webhook_url: (res3.data as any).webhook_url || null,
      discord_muted_until: null,
      public_widgets: ["streak", "contributions", "opensource"] as WidgetKey[],
      preferred_locale: defaultLocale,
    };
  }

  return failedSettingsResult(userId, res3.error);
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Local leaderboard demo: no database, so settings come from memory.
  if (isLeaderboardDemo()) {
    return settingsResponse(demoSettings(session.githubLogin || "demo"));
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json(
      { error: "Failed to fetch user settings" },
      { status: 500 }
    );
  }

  const cacheKey = `settings:${user.id}`;
  const SETTINGS_TTL = 5 * 60;

  const cached = await cacheGet<Record<string, unknown>>(
    cacheKey,
    SETTINGS_TTL
  );
  if (cached) {
    return settingsResponse(cached);
  }

  // Signed-in pages load the settings, and the cache above limits this to one
  // write every few minutes.
  recordVisit(user.id);

  const result = await fetchUserSettings(user.id);

  if (result.error) {
    logError(result.error, {
      endpoint: "/api/user/settings",
      operation: "fetch user settings",
      userId: user.id,
    });
    return NextResponse.json(
      { error: "Failed to fetch user settings" },
      { status: 500 }
    );
  }

  const responseData = {
    id: user.id,
    github_login: session.githubLogin || "",
    bio: result.data?.bio ?? "",
    is_public: result.data?.is_public ?? false,
    public_since: result.data?.public_since ?? null,
    show_weekly_goals: result.data?.show_weekly_goals ?? false,
    leaderboard_opt_in: result.leaderboard_opt_in,
    weekly_digest_opt_in: result.weekly_digest_opt_in,
    pinned_repos: result.pinned_repos,
    has_wakatime_key:
      !!result.wakatime_api_key_encrypted && !!result.wakatime_api_key_iv,
    discord_webhook_url: result.discord_webhook_url,
    timezone: result.timezone,
    webhook_url: result.webhook_url ?? null,
    discord_muted_until: result.discord_muted_until ?? null,
    public_widgets: result.public_widgets,
    preferred_locale: result.preferred_locale,
    seen_onboarding: result.data?.seen_onboarding === true,
  };

  await cacheSet(cacheKey, responseData, SETTINGS_TTL);
  return settingsResponse(responseData);
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isLeaderboardDemo()) {
    const changes = await req.json().catch(() => null);
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }
    return settingsResponse(
      saveDemoSettings(session.githubLogin || "demo", changes)
    );
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch (e) {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const {
    is_public,
    show_weekly_goals,
    leaderboard_opt_in,
    weekly_digest_opt_in,
    pinned_repos,
    wakatime_api_key,
    discord_webhook_url,
    timezone,
    bio,
    webhook_url,
    discord_muted_until,
    public_widgets,
    seen_onboarding,
    preferred_locale,
  } = body;

  const settingsResult = await fetchUserSettings(user.id);
  if (settingsResult.error) {
    logError(settingsResult.error, {
      endpoint: "/api/user/settings",
      operation: "fetch settings before update",
      userId: user.id,
    });
    return NextResponse.json(
      { error: "Failed to fetch user settings" },
      { status: 500 }
    );
  }

  const {
    hasLeaderboardOptIn,
    hasPinnedRepos,
    hasWakatimeKey,
    hasWeeklyDigestOptIn,
    hasDiscordSettings,
    hasBio,
    hasWebhookUrl,
    hasDiscordMutedUntil,
    hasPublicWidgets,
    hasPreferredLocale,
  } = settingsResult;
  if (
    leaderboard_opt_in === true &&
    (await isBlockedFromLeaderboard(session.githubId))
  ) {
    return leaderboardBlockedResponse();
  }

  const updates: any = {};

  if (
    is_public !== undefined &&
    is_public !== null &&
    typeof is_public === "boolean"
  ) {
    updates.is_public = is_public;
    updates.public_since = is_public ? new Date().toISOString() : null;
  }

  if (
    hasLeaderboardOptIn &&
    leaderboard_opt_in !== undefined &&
    leaderboard_opt_in !== null &&
    typeof leaderboard_opt_in === "boolean"
  ) {
    updates.leaderboard_opt_in = leaderboard_opt_in;
    if (leaderboard_opt_in) {
      const existingPublicSince = settingsResult.data?.public_since;
      const alreadyPublicWithTimestamp =
        settingsResult.data?.is_public === true && Boolean(existingPublicSince);
      updates.is_public = true;
      if (!alreadyPublicWithTimestamp) {
        updates.public_since = new Date().toISOString();
      } else if (updates.public_since === null) {
        updates.public_since = existingPublicSince;
      }
    }
  }

  if (
    show_weekly_goals !== undefined &&
    show_weekly_goals !== null &&
    typeof show_weekly_goals === "boolean"
  ) {
    updates.show_weekly_goals = show_weekly_goals;
  }

  if (
    hasWebhookUrl &&
    (typeof webhook_url === "string" || webhook_url === null)
  ) {
    if (webhook_url && !(await isSafeUrl(webhook_url)))
      return NextResponse.json(
        { error: "Invalid webhook URL" },
        { status: 400 }
      );
    updates.webhook_url = webhook_url;
  }

  if (
    hasWeeklyDigestOptIn &&
    weekly_digest_opt_in !== undefined &&
    weekly_digest_opt_in !== null &&
    typeof weekly_digest_opt_in === "boolean"
  ) {
    updates.weekly_digest_opt_in = weekly_digest_opt_in;
  }

  if (
    hasPinnedRepos &&
    pinned_repos !== undefined &&
    pinned_repos !== null &&
    Array.isArray(pinned_repos)
  ) {
    if (pinned_repos.length > MAX_PINNED_REPOS)
      return NextResponse.json(
        { error: `Maximum ${MAX_PINNED_REPOS} pins allowed` },
        { status: 400 }
      );
    // Pins are looked up on GitHub by name, with the server's credential on
    // the public profile, so only well-formed "owner/name" values are kept.
    if (!pinned_repos.every(isValidRepoFullName))
      return NextResponse.json(
        { error: "Pinned repositories must be owner/name" },
        { status: 400 }
      );
    // GitHub names are case-insensitive: keep the first spelling of each.
    const seen = new Set<string>();
    updates.pinned_repos = pinned_repos.filter((name) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  if (typeof seen_onboarding === "boolean")
    updates.seen_onboarding = seen_onboarding;

  if (hasBio && bio !== undefined) {
    const result = validateTextInput(bio, "Bio", 500);
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: 400 });
    updates.bio = result.value;
  }

  if (hasWakatimeKey && wakatime_api_key !== undefined) {
    if (wakatime_api_key === "") {
      updates.wakatime_api_key_encrypted = null;
      updates.wakatime_api_key_iv = null;
    } else if (typeof wakatime_api_key === "string") {
      try {
        const { encrypted, iv } = encryptToken(wakatime_api_key);
        updates.wakatime_api_key_encrypted = encrypted;
        updates.wakatime_api_key_iv = iv;
      } catch (err) {
        return NextResponse.json(
          { error: "Failed to encrypt Wakatime key" },
          { status: 500 }
        );
      }
    }
  }

  if (hasDiscordSettings && discord_webhook_url !== undefined) {
    if (discord_webhook_url === null || discord_webhook_url === "") {
      updates.discord_webhook_url = null;
    } else if (!isValidDiscordWebhookUrl(discord_webhook_url)) {
      return NextResponse.json(
        { error: "Invalid Discord Webhook URL" },
        { status: 400 }
      );
    } else {
      updates.discord_webhook_url = discord_webhook_url;
    }
  }

  if (
    hasDiscordSettings &&
    timezone !== undefined &&
    typeof timezone === "string"
  ) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      return NextResponse.json({ error: "Invalid timezone" }, { status: 400 });
    }
    updates.timezone = timezone;
  }

  if (hasDiscordMutedUntil && discord_muted_until !== undefined) {
    // Require an explicit zone so the mute expires at the same instant on every server.
    if (
      discord_muted_until !== null &&
      (typeof discord_muted_until !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/.test(
          discord_muted_until
        ) ||
        !isValid(parseISO(discord_muted_until)))
    ) {
      return NextResponse.json(
        { error: "Invalid Discord mute timestamp" },
        { status: 400 }
      );
    }
    updates.discord_muted_until = discord_muted_until;
  }

  if (
    hasPublicWidgets &&
    public_widgets !== undefined &&
    Array.isArray(public_widgets)
  ) {
    updates.public_widgets = sanitizePublicWidgets(public_widgets);
  }

  if (
    hasPreferredLocale &&
    preferred_locale !== undefined &&
    preferred_locale !== null
  ) {
    // Reject rather than store: an unsupported value is persisted and then used
    // to pick a message bundle on every later render.
    if (!isValidLocale(preferred_locale)) {
      return NextResponse.json(
        { error: "Unsupported locale" },
        { status: 400 }
      );
    }
    updates.preferred_locale = preferred_locale;
  }

  // A PATCH whose fields were all absent, null, or unsupported by this schema
  // leaves nothing to write; skip the round-trip rather than issuing an empty
  // UPDATE.
  const hasUpdates = Object.keys(updates).length > 0;

  const { data: stored, error: updateError } = hasUpdates
    ? await supabaseAdmin
        .from("users")
        .update(updates)
        .eq("id", user.id)
        .select("is_public, leaderboard_opt_in")
        .single()
    : { data: null, error: null };

  if (updateError) {
    console.error("[settings] Failed to persist settings update:", updateError);
    return NextResponse.json(
      { error: "Failed to update settings" },
      { status: 500 }
    );
  }

  if (updates.leaderboard_opt_in === false)
    await keepOptOutOnRestore(session.githubId);

  // The check above failed, or an admin hid them just after it. Only joining
  // the board made this profile public, so it goes back to private.
  const refused =
    updates.leaderboard_opt_in === true && stored?.leaderboard_opt_in === false;
  if (refused && is_public !== true && !settingsResult.data?.is_public) {
    const { error } = await supabaseAdmin
      .from("users")
      .update({ is_public: false, public_since: null })
      .eq("id", user.id);
    if (error)
      console.error("[settings] Failed to make profile private again:", error);
  }

  // GET caches the settings payload for 5 minutes, so a write that does not
  // evict it leaves the settings page showing the old values.
  if (hasUpdates) {
    try {
      await cacheDelete(`settings:${user.id}`);
    } catch (err) {
      console.error("[settings] Failed to invalidate settings cache:", err);
    }
  }

  // Public profile pages are cached for hours, in the data cache and at the
  // CDN. Any settings write can change what they show (visibility, hidden
  // widgets, bio, pinned repos), and making a profile private has to take
  // effect at once. The CDN copies carry the same tag (api/public-page), so
  // this purges them too.
  const profileLogin = settingsResult.data?.github_login || session.githubLogin;
  if (hasUpdates && profileLogin) {
    try {
      invalidatePublicProfile(profileLogin);
    } catch (err) {
      console.error(
        "[settings] Failed to invalidate public profile cache:",
        err
      );
    }
  }

  // #1779: a change to leaderboard visibility must invalidate the leaderboard
  // cache, or an opted-out user stays listed for up to an hour (and an opted-in
  // user stays missing for the same window).
  if (
    updates.is_public !== undefined ||
    updates.leaderboard_opt_in !== undefined
  ) {
    // Someone leaving the board is taken off the saved boards at once;
    // someone joining is added after the response (their own stats only),
    // and the refresh job rebuilds the boards in full later.
    const leaving =
      updates.is_public === false || updates.leaderboard_opt_in === false;
    try {
      await clearLeaderboardCache({
        remove: leaving && profileLogin ? [profileLogin] : [],
        removeIds: leaving ? [user.id] : [],
      });
    } catch (err) {
      // The settings write already succeeded; a cache miss is not worth a 500.
      console.error("[settings] Failed to clear leaderboard cache:", err);
    }

    // The rest of the change is saved and its caches are cleared.
    if (refused) return leaderboardBlockedResponse();

    const wasListed =
      settingsResult.data?.is_public === true &&
      settingsResult.data?.leaderboard_opt_in === true;
    const nowListed =
      stored?.is_public === true && stored.leaderboard_opt_in === true;
    if (!leaving && !wasListed && nowListed && profileLogin) {
      const login = profileLogin;
      try {
        after(() =>
          addPlayerToBoards({
            id: user.id,
            github_login: login,
            is_sponsor: false,
          })
            .then(() => invalidatePublicProfile(login))
            .catch((err) =>
              console.error("[settings] Could not add player to boards:", err)
            )
        );
      } catch {
        // Outside a request scope (tests): the refresh job adds them.
      }
    }
  }

  // A profile that just went public is new to search engines; tell them
  // after the response is sent.
  if (updates.is_public === true && profileLogin) {
    try {
      after(() => submitToIndexNow([`/u/${profileLogin.toLowerCase()}`]));
    } catch {
      // Outside a request scope (tests): nothing to notify.
    }
  }

  return settingsResponse({
    id: user.id,
    github_login: session.githubLogin || "",
    bio: written(updates, "bio", settingsResult.data?.bio ?? ""),
    is_public: written(
      updates,
      "is_public",
      settingsResult.data?.is_public ?? false
    ),
    public_since: written(
      updates,
      "public_since",
      settingsResult.data?.public_since ?? null
    ),
    show_weekly_goals: written(
      updates,
      "show_weekly_goals",
      settingsResult.data?.show_weekly_goals ?? false
    ),
    leaderboard_opt_in: written(
      updates,
      "leaderboard_opt_in",
      settingsResult.leaderboard_opt_in
    ),
    weekly_digest_opt_in: written(
      updates,
      "weekly_digest_opt_in",
      settingsResult.weekly_digest_opt_in
    ),
    pinned_repos: written(updates, "pinned_repos", settingsResult.pinned_repos),
    has_wakatime_key:
      !!written(
        updates,
        "wakatime_api_key_encrypted",
        settingsResult.wakatime_api_key_encrypted
      ) &&
      !!written(
        updates,
        "wakatime_api_key_iv",
        settingsResult.wakatime_api_key_iv
      ),
    discord_webhook_url: written(
      updates,
      "discord_webhook_url",
      settingsResult.discord_webhook_url
    ),
    timezone: written(updates, "timezone", settingsResult.timezone),
    webhook_url: written(updates, "webhook_url", settingsResult.webhook_url),
    discord_muted_until: written(
      updates,
      "discord_muted_until",
      settingsResult.discord_muted_until
    ),
    public_widgets: written(
      updates,
      "public_widgets",
      settingsResult.public_widgets
    ),
    preferred_locale: written(
      updates,
      "preferred_locale",
      settingsResult.preferred_locale
    ),
  });
}
