import { safeWebhookFetch } from "@/lib/safe-webhook-fetch";
const DISCORD_WEBHOOK_REGEX =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const MAX_RETRIES = 1;

/** Shared check so routes and the sender accept exactly the same URLs. */
export function isValidDiscordWebhookUrl(
  webhookUrl: unknown
): webhookUrl is string {
  return (
    typeof webhookUrl === "string" && DISCORD_WEBHOOK_REGEX.test(webhookUrl)
  );
}

function validateWebhookUrl(webhookUrl: string) {
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    throw new Error("Invalid Discord webhook URL");
  }
}

/**
 * Sends a generic JSON payload to a Discord webhook, handling rate limits automatically.
 * @param webhookUrl - The Discord webhook URL.
 * @param payload - The JSON payload to send.
 * @param retryCount - The current retry iteration (internal use).
 * @returns A promise that resolves to true if successful.
 */
export async function sendDiscordWebhook(
  webhookUrl: string,
  payload: any,
  retryCount = 0
) {
  validateWebhookUrl(webhookUrl);
  // lgtm[js/request-forgery] - URL is validated by validateWebhookUrl() against a strict Discord-only regex
  const res = await safeWebhookFetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  // Handle Discord rate limiting
  if (res.status === 429) {
    if (retryCount >= MAX_RETRIES) {
      throw new Error("Discord webhook rate limit exceeded");
    }
    const retryAfter = Math.min(
      10,
      Math.max(1, Number(res.headers.get("retry-after")) || 1)
    );
    await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
    return sendDiscordWebhook(webhookUrl, payload, retryCount + 1);
  }
  if (!res.ok) {
    throw new Error(`Discord Webhook failed: ${res.status} ${res.statusText}`);
  }
  return true;
}

/** The kit's colours, as Discord takes them. */
const COLOUR = {
  green: 0x2fdc6c,
  orange: 0xff7a2a,
  gold: 0xffbe2e,
  cyan: 0x22d8ff,
};

/** Discord fetches the pictures itself, so they need the public address. */
function siteUrl(): string {
  const url = (process.env.NEXTAUTH_URL ?? "").replace(/\/+$/, "");
  return url.startsWith("https://") ? url : "https://devtrack.live";
}

/** One message from Bit. The title and the line under the text open `path`. */
function sendMessage(
  webhookUrl: string,
  {
    title,
    text,
    colour,
    path,
    linkText,
    fields,
    image,
  }: {
    title: string;
    text: string;
    colour: number;
    path: string;
    linkText: string;
    fields?: { name: string; value: string; inline: boolean }[];
    /** A picture in public/email. */
    image?: string;
  }
) {
  const site = siteUrl();
  const link = `${site}${path}`;
  return sendDiscordWebhook(webhookUrl, {
    username: "Bit from DevTrack",
    avatar_url: `${site}/email/bit.png`,
    embeds: [
      {
        title,
        url: link,
        description: `${text}\n\n**[${linkText}](${link})**`,
        color: colour,
        ...(fields && { fields }),
        ...(image && { image: { url: `${site}/email/${image}` } }),
        footer: { text: "DevTrack" },
        timestamp: new Date().toISOString(),
      },
    ],
  });
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/**
 * Sends a test notification to verify a newly linked Discord webhook.
 * @param webhookUrl - The Discord webhook URL.
 * @param username - The GitHub username of the user.
 * @returns A promise resolving to true on success.
 */
export async function sendTestNotification(
  webhookUrl: string,
  username: string
) {
  return sendMessage(webhookUrl, {
    title: "Discord is connected!",
    text: `Hey **${username}**, Bit here. Streak reminders, milestones and your weekly summary will land in this channel.`,
    colour: COLOUR.green,
    path: "/dashboard",
    linkText: "Open DevTrack",
  });
}

/**
 * Sends a warning notification to a user whose current streak is at risk of expiring.
 * @param webhookUrl - The Discord webhook URL.
 * @param username - The GitHub username.
 * @param currentStreak - The user's current streak length.
 * @returns A promise resolving to true on success.
 */
export async function sendStreakAtRisk(
  webhookUrl: string,
  username: string,
  currentStreak: number
) {
  return sendMessage(webhookUrl, {
    title: "Your streak ends at midnight!",
    text: `Hey **${username}**, no commits yet today. Push one before midnight to keep your streak of **${days(currentStreak)}** alive.`,
    colour: COLOUR.orange,
    path: "/dashboard/activity",
    linkText: "See your streak",
  });
}

/**
 * Sends a celebratory notification when a user reaches a significant streak milestone.
 * @param webhookUrl - The Discord webhook URL.
 * @param username - The GitHub username.
 * @param streak - The milestone streak length reached.
 * @returns A promise resolving to true on success.
 */
export async function sendMilestoneReached(
  webhookUrl: string,
  username: string,
  streak: number
) {
  return sendMessage(webhookUrl, {
    title: `${days(streak)} in a row!`,
    text: `**${username}** just hit a **${streak}-day** streak. Keep it going.`,
    colour: COLOUR.gold,
    path: "/dashboard/activity",
    linkText: "See your streak",
    image: "trophy-gold.png",
  });
}

/**
 * Sends a weekly summary of the user's coding activity to their Discord webhook.
 * @param webhookUrl - The Discord webhook URL.
 * @param username - The GitHub username.
 * @param stats - An object containing the weekly commit, PR, and active days counts.
 *   A `prs` of null means the count is unavailable, and its field is left out.
 * @returns A promise resolving to true on success.
 */
export async function sendWeeklySummary(
  webhookUrl: string,
  username: string,
  stats: { commits: number; prs: number | null; activeDays: number }
) {
  const field = (name: string, value: string) => ({
    name,
    value: `**${value}**`,
    inline: true,
  });
  return sendMessage(webhookUrl, {
    title: "Your week on DevTrack",
    text: `Here is your last week, **${username}**.`,
    colour: COLOUR.cyan,
    path: "/dashboard",
    linkText: "Open your dashboard",
    fields: [
      field("Commits", `${stats.commits}`),
      ...(stats.prs === null ? [] : [field("Pull Requests", `${stats.prs}`)]),
      field("Active Days", `${stats.activeDays} / 7`),
    ],
  });
}
