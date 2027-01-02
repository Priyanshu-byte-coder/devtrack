/**
 * Weekly digest email template builder.
 *
 * Produces an HTML version in DevTrack's neon arcade look and a plain-text
 * fallback. Email clients are not browsers, so the HTML sticks to what they
 * all render:
 *   • Tables and inline styles only; no flexbox, grid or <style> rules.
 *   • Stepped pixel corners built from table cells (border-radius and
 *     clip-path are dropped by several clients anyway).
 *   • Jersey 10 and Chakra Petch where the client loads web fonts (Apple Mail,
 *     iOS); Gmail and Outlook fall back to a heavy condensed system font.
 *   • Pictures (the header, Bit, the tier trophies) are static PNGs in
 *     public/email, drawn by scripts/generate-email-art.mjs. Every image has
 *     alt text and the layout reads fine with images blocked.
 *   • Dark only: `color-scheme: dark` says so. Some apps recolour emails all
 *     the same, so every coloured text sits on a background set in the same
 *     cell or above it as a plain colour: they turn together and stay readable.
 * Every section is skipped when its data is missing, so a user without
 * metrics still gets a sensible email.
 */

import type { DigestMetrics } from "@/lib/weekly-digest";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { languageColor } from "@/lib/language-colors";
import {
  DISCORD_INVITE_URL,
  WHATSAPP_COMMUNITY_URL,
} from "@/lib/community-links";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function pluralise(
  n: number,
  singular: string,
  plural = `${singular}s`
): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

function appUrl(): string {
  return (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "");
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}TH`;
  return `${n}${["TH", "ST", "ND", "RD"][n % 10] ?? "TH"}`;
}

// ─── Brand ────────────────────────────────────────────────────────────────────

// The site's colours, from src/components/nd/kit.css.
const GROUND = "#020204";
const TEXT = "#f4f6ff";
const SOFT = "#d3d7e4";
const EMPTY = "#232838";
const GREEN = "#2fdc6c";
const ON_GREEN = "#021207";
const CYAN = "#22d8ff";
const GOLD = "#ffbe2e";
const ORANGE = "#ff7a2a";
const PURPLE = "#c582ff";

const HEADLINE =
  "'Jersey 10',Impact,'HelveticaNeue-CondensedBold','Avenir Next Condensed','Arial Narrow',sans-serif-condensed,sans-serif";
const BODY =
  "'Chakra Petch',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Heading type at a size; `font-synthesis` stops a fake bold of Jersey 10. */
const headline = (size: number, colour: string) =>
  `font-family:${HEADLINE};font-size:${size}px;font-weight:700;font-synthesis:none;line-height:1;color:${colour};`;

const body = (size: number, colour = SOFT) =>
  `font-family:${BODY};font-size:${size}px;line-height:1.5;color:${colour};`;

/** A section, with its heading in the section's colour. */
function section(inner: string, heading?: string, colour = CYAN): string {
  return `<tr><td style="background:${GROUND};padding:0 20px 44px 20px;">
  ${heading ? `<h2 style="margin:0 0 16px 0;${headline(36, colour)}">${heading}</h2>` : ""}
  ${inner}
</td></tr>`;
}

/** A panel with a solid outline and one step cut out of each corner. */
function pixelFrame(
  inner: string,
  colour: string,
  background = GROUND
): string {
  const cell = (bg: string, width = "") =>
    `<td ${width}height="6" style="${width ? "width:6px;" : ""}height:6px;background:${bg};font-size:0;line-height:0;">&nbsp;</td>`;
  const edge = `<tr>${cell(GROUND, 'width="6" ')}${cell(colour)}${cell(GROUND, 'width="6" ')}</tr>`;
  const side = `<td width="6" style="width:6px;background:${colour};font-size:0;line-height:0;">&nbsp;</td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
  ${edge}
  <tr>${side}<td style="background:${background};padding:0;">${inner}</td>${side}</tr>
  ${edge}
</table>`;
}

/** A button as wide as the email. Green is the one thing to press. */
function button(
  text: string,
  href: string,
  colour = GREEN,
  main = false
): string {
  const background = main ? colour : GROUND;
  return pixelFrame(
    `<a href="${esc(href)}" style="display:block;background:${background};padding:${main ? "16px 12px 18px" : "10px 12px 12px"};text-align:center;text-decoration:none;${headline(main ? 38 : 28, main ? ON_GREEN : colour)}">${text}</a>`,
    colour,
    background
  );
}

/** Seven big squares, one per day, lit for the days with commits. */
function dayBlocks(activeDays: number): string {
  const cells = Array.from(
    { length: 7 },
    (_, i) =>
      `${i ? `<td width="6" style="width:6px;font-size:0;line-height:0;">&nbsp;</td>` : ""}<td height="44" style="height:44px;padding:0;background:${i < activeDays ? ORANGE : EMPTY};font-size:0;line-height:0;">&nbsp;</td>`
  ).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;table-layout:fixed;"><tr>${cells}</tr></table>`;
}

/** One score: a huge number, what it counts, and anything that goes under it. */
function score(
  name: string,
  value: string,
  colour: string,
  extra = ""
): string {
  // Two of these sit side by side on a phone, so four digits get smaller type.
  const size = /^[\d,]{4,}$/.test(value) ? 58 : 84;
  return `<p style="margin:0;${headline(size, colour)}">${value}</p>
    <p style="margin:2px 0 0 0;${body(18, TEXT)}">${name}</p>
    ${extra}`;
}

/** Short pixel headline, then one plain line under it. */
function verdict(m: DigestMetrics | null): { title: string; line: string } {
  if (!m)
    return {
      title: "Your week is in.",
      line: "This week's numbers are still being counted. Your dashboard has the latest.",
    };
  const r = m.weeklyRank;
  if (m.weeklyCommits === 0 && !m.prsThisWeek)
    return {
      title: "Game paused.",
      line: "A quiet week. One commit starts the next run.",
    };
  if (r?.rank === 1)
    return {
      title: "Number one.",
      line: `Top of the weekly board out of ${r.players} players. Defend the title.`,
    };
  if (r && r.rank <= 3)
    return {
      title: `${ordinal(r.rank)} place.`,
      line: "On the weekly podium. The top spot is in reach.",
    };
  if (m.weeklyActiveDays >= 7)
    return {
      title: "Perfect week.",
      line: "Seven days out of seven. That's how high scores are built.",
    };
  if (m.streak.current !== null && m.streak.current >= 7)
    return {
      title: `${m.streak.current}-day run.`,
      line: "Your streak is alive. Keep it going this week.",
    };
  return {
    title: "Level complete.",
    line: `${pluralise(m.weeklyCommits, "commit")} shipped this week. Keep the run going.`,
  };
}

// ─── HTML template ────────────────────────────────────────────────────────────

export interface DigestEmailData {
  githubLogin: string;
  metrics: DigestMetrics | null;
  unsubscribeUrl: string;
  weekLabel: string; // the days the numbers cover, e.g. "15–21 December 2026"
  /** Where the art lives; defaults to this site's /email folder. */
  assetBase?: string;
}

export function buildDigestHtml(data: DigestEmailData): string {
  const { githubLogin, metrics: m, unsubscribeUrl, weekLabel } = data;
  const base = appUrl();
  const art = (data.assetBase ?? `${base}/email`).replace(/\/$/, "");
  const v = verdict(m);

  // Inbox preview line, hidden in the body.
  let preview = "Your week on DevTrack.";
  if (m) {
    const figures = [pluralise(m.weeklyCommits, "commit")];
    if (m.prsThisWeek !== null) figures.push(pluralise(m.prsThisWeek, "PR"));
    if (m.streak.current !== null && m.streak.current > 0)
      figures.push(`a ${m.streak.current}-day streak`);
    preview = `${new Intl.ListFormat("en-GB").format(figures)} this week.`;
  }

  // ── Scores ────────────────────────────────────────────────────────────────
  const commits =
    m && score("Commits", m.weeklyCommits.toLocaleString("en-US"), GREEN);
  const prs =
    m && m.prsThisWeek !== null
      ? score("PRs opened", m.prsThisWeek.toLocaleString("en-US"), CYAN)
      : null;
  const scoresHtml = m
    ? section(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td${prs ? ' width="50%"' : ""} valign="top" style="padding:0 0 28px 0;">${commits}</td>
      ${prs ? `<td width="50%" valign="top" style="padding:0 0 28px 12px;">${prs}</td>` : ""}
    </tr>
  </table>
  ${score("Active days", `${m.weeklyActiveDays}/7`, ORANGE, dayBlocks(m.weeklyActiveDays))}
  ${
    m.streak.current === null
      ? ""
      : `<div style="padding-top:28px;">${score(
          "Streak",
          `${m.streak.current}<span style="font-size:44px;">&nbsp;${m.streak.current === 1 ? "DAY" : "DAYS"}</span>`,
          GOLD,
          m.streak.longest !== null
            ? `<p style="margin:0;${body(16)}">Longest streak: ${pluralise(m.streak.longest, "day")}</p>`
            : ""
        )}</div>`
  }`
      )
    : section(
        `<p style="margin:0;${body(18)}">This week's numbers aren't ready yet. Your <a href="${esc(base)}/dashboard" style="color:${CYAN};">dashboard</a> always has the latest.</p>`
      );

  // ── Rank: the tier's trophy, as big as the email is wide ──────────────────
  const rank = m?.weeklyRank;
  const tier = rank?.tier ? TIER_STYLE[rank.tier] : null;
  const topPct = rank
    ? Math.max(1, Math.ceil((rank.rank / Math.max(rank.players, 1)) * 100))
    : 0;
  const rankColour = tier?.accent ?? GOLD;
  const rankHtml = rank
    ? `${
        tier && rank.tier
          ? `<tr><td align="center" style="background:${GROUND};padding:0;line-height:0;font-size:0;">
  <img src="${esc(art)}/trophy-${rank.tier}.png" width="480" alt="${tier.label} trophy" style="display:block;width:100%;max-width:480px;height:auto;margin:0 auto;border:0;${body(16, TEXT)}">
</td></tr>`
          : ""
      }
${section(
  `<p style="margin:0;${headline(96, rankColour)}">${rank.rank <= 3 ? ordinal(rank.rank) : `#${rank.rank}`} <span style="font-size:36px;color:${TEXT};">of ${rank.players}</span></p>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr>
    <td style="background:${rankColour};padding:6px 12px 8px 12px;white-space:nowrap;${headline(28, GROUND)}">TOP ${topPct}%</td>
    ${tier ? `<td style="padding:6px 0 8px 14px;white-space:nowrap;${headline(28, rankColour)}">${tier.label} tier</td>` : ""}
  </tr></table>`,
  "Weekly rank",
  rankColour
)}`
    : "";

  // ── Languages: one stacked bar, GitHub style, with a key ──────────────────
  const langs = m?.topLanguages ?? [];
  const langTotal = langs.reduce((s, l) => s + l.percentage, 0) || 1;
  const languagesHtml =
    langs.length > 0
      ? section(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${langs
      .map((l) => {
        const w = Math.max(1, Math.round((l.percentage / langTotal) * 100));
        return `<td width="${w}%" height="44" style="width:${w}%;height:44px;background:${languageColor(l.name)};font-size:0;line-height:0;">&nbsp;</td>`;
      })
      .join("")}
  </tr></table>
  <p style="margin:14px 0 0 0;${body(17, TEXT)}line-height:1.9;">
    ${langs
      .map(
        (l) =>
          `<span style="white-space:nowrap;margin-right:18px;"><span style="display:inline-block;width:14px;height:14px;background:${languageColor(l.name)};"></span>&nbsp;${esc(l.name)} <span style="color:${SOFT};">${Math.round(l.percentage)}%</span></span>`
      )
      .join(" ")}
  </p>`,
          "Languages",
          PURPLE
        )
      : "";

  // ── Top repositories ──────────────────────────────────────────────────────
  const reposHtml =
    m && m.topRepos.length > 0
      ? section(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${m.topRepos
      .map(
        (r, i) => `<tr>
      <td width="36" valign="top" style="width:36px;padding:8px 0;${headline(32, CYAN)}">${i + 1}</td>
      <td valign="top" style="padding:10px 12px 10px 0;${body(17, TEXT)}word-break:break-word;"><a href="${esc(r.url)}" style="color:${TEXT};text-decoration:none;font-weight:600;">${esc(r.name)}</a></td>
      <td align="right" valign="top" style="padding:10px 0;white-space:nowrap;${body(16)}">${pluralise(r.commits, "commit")}</td>
    </tr>`
      )
      .join("")}
  </table>`,
          "Most active repos"
        )
      : "";

  return `<!DOCTYPE html>
<html lang="en" style="color-scheme:dark;">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>Your week on DevTrack, ${esc(weekLabel)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;600&family=Jersey+10&display=swap" rel="stylesheet">
</head>
<body bgcolor="${GROUND}" style="margin:0;padding:0;background:${GROUND};color:${TEXT};color-scheme:dark;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${GROUND};">${esc(preview)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${GROUND}" style="background:${GROUND};">
    <tr>
      <td align="center" style="padding:0 0 32px 0;">

        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${GROUND};">

          <!-- Header: HIGH SCORE in blocks, Bit cheering on top -->
          <tr>
            <td style="background:${GROUND};padding:0;line-height:0;font-size:0;">
              <a href="${esc(base)}" style="display:block;text-decoration:none;">
                <img src="${esc(art)}/week-header.png" width="600" alt="DevTrack weekly high score" style="display:block;width:100%;max-width:600px;height:auto;border:0;background:${GROUND};${headline(36, GOLD)}">
              </a>
            </td>
          </tr>

          <!-- Headline -->
          <tr>
            <td style="background:${GROUND};padding:20px 20px 40px 20px;">
              <p style="margin:0 0 10px 0;${body(17, CYAN)}">@${esc(githubLogin)} &middot; ${esc(weekLabel)}</p>
              <h1 style="margin:0;${headline(60, TEXT)}">${esc(v.title)}</h1>
              <p style="margin:12px 0 0 0;${body(18)}">${esc(v.line)}</p>
            </td>
          </tr>

          ${scoresHtml}
          ${rankHtml}
          ${languagesHtml}
          ${reposHtml}

          <!-- Press start -->
          ${section(
            `${button("Press start", `${base}/dashboard`, GREEN, true)}
              <div style="height:14px;font-size:0;line-height:0;">&nbsp;</div>
              ${button("See the leaderboard", `${base}/leaderboard`, CYAN)}
              <div style="height:14px;font-size:0;line-height:0;">&nbsp;</div>
              ${button("Your profile", `${base}/u/${encodeURIComponent(githubLogin)}`, GOLD)}`
          )}

          <!-- Community: WhatsApp and Discord invites -->
          ${section(
            `<p style="margin:0 0 16px 0;${body(17)}">Meet other players and help shape what DevTrack builds next.</p>
              ${button("Join on WhatsApp", WHATSAPP_COMMUNITY_URL, GREEN)}
              <div style="height:14px;font-size:0;line-height:0;">&nbsp;</div>
              ${button("Join the Discord", DISCORD_INVITE_URL, PURPLE)}`,
            "Multiplayer",
            PURPLE
          )}

          <!-- Sign-off -->
          <tr>
            <td style="background:${GROUND};padding:0 20px 24px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td width="140" valign="middle" style="width:140px;padding:0 18px 0 0;">
                  <img src="${esc(art)}/bit.png" width="140" height="140" alt="Bit" style="display:block;width:140px;height:140px;border:0;">
                </td>
                <td valign="middle" style="${headline(36, GREEN)}">See you next week, player.</td>
              </tr></table>
              <p style="margin:24px 0 0 0;${body(15)}">
                You get this once a week because the weekly digest is on in your
                <a href="${esc(base)}/dashboard/settings" style="color:${TEXT};">DevTrack settings</a>.
                <a href="${esc(unsubscribeUrl)}" style="color:${TEXT};text-decoration:underline;">Unsubscribe</a>
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ─── Plain-text fallback ──────────────────────────────────────────────────────

export function buildDigestText(data: DigestEmailData): string {
  const { githubLogin, metrics: m, unsubscribeUrl, weekLabel } = data;
  const base = appUrl();
  const v = verdict(m);

  const lines: string[] = [
    `DEVTRACK · WEEKLY HIGH SCORE`,
    weekLabel,
    ``,
    `Player 1: @${githubLogin}`,
    `${v.title.toUpperCase()} ${v.line}`,
    ``,
  ];

  if (m) {
    lines.push(
      `HI-SCORES`,
      `  Commits:      ${m.weeklyCommits}`,
      ...(m.prsThisWeek !== null ? [`  PRs opened:   ${m.prsThisWeek}`] : []),
      `  Active days:  ${m.weeklyActiveDays}/7`
    );
    if (m.streak.current !== null && m.streak.current > 0) {
      lines.push(`  Current streak: ${pluralise(m.streak.current, "day")}`);
      if (m.streak.longest !== null)
        lines.push(`  Longest streak: ${pluralise(m.streak.longest, "day")}`);
    }
    lines.push(``);

    if (m.weeklyRank) {
      const tier = m.weeklyRank.tier
        ? ` · ${TIER_STYLE[m.weeklyRank.tier].label}`
        : "";
      lines.push(
        `Weekly rank: #${m.weeklyRank.rank} of ${m.weeklyRank.players}${tier}`,
        ``
      );
    }

    if (m.topLanguages.length > 0) {
      lines.push(`Languages`);
      m.topLanguages.forEach((l) => {
        lines.push(`  ${l.name.padEnd(14)} ${Math.round(l.percentage)}%`);
      });
      lines.push(``);
    }

    if (m.topRepos.length > 0) {
      lines.push(`Most active repos`);
      m.topRepos.forEach((r, i) => {
        lines.push(`  ${i + 1}. ${r.name} (${pluralise(r.commits, "commit")})`);
      });
      lines.push(``);
    }
  }

  lines.push(
    `Press start: ${base}/dashboard`,
    `Leaderboard: ${base}/leaderboard`,
    `Join the DevTrack WhatsApp community: ${WHATSAPP_COMMUNITY_URL}`,
    `Join the DevTrack Discord: ${DISCORD_INVITE_URL}`,
    ``,
    `See you next week, player.`,
    `You get this once a week because the weekly digest is on.`,
    `Unsubscribe: ${unsubscribeUrl}`,
    ``
  );

  return lines.join("\n");
}
