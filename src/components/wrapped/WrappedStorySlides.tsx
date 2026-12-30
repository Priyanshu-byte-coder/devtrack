"use client";

import {
  Fragment,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { WrappedStats } from "@/lib/wrapped";
import { languageColor } from "@/lib/language-colors";
import LanguageShareInfo from "@/components/LanguageShareInfo";
import type { SceneId } from "./show/scenes";
import { vivid } from "./show/vivid";

type Translate = (
  key: string,
  values?: Record<string, string | number>
) => string;

export interface StoryHelpers {
  t: Translate;
  formatNumber: (value: number) => string;
  /** Month name for a 0-based month index. */
  formatMonth: (month: number, style?: "long" | "short" | "narrow") => string;
  /** Weekday name for a 0-based index, Sunday first. */
  formatWeekday: (day: number) => string;
  formatPeakHour: (peak: WrappedStats["peakCodingHour"]) => string;
  formatRepoName: (name: string) => string;
  persona: { name: string; description: string; reason: string } | null;
}

export interface Story {
  id: SceneId;
  /** Colour of the big words, over the same colour of light. */
  color: string;
  /** Auto-advance time; null waits for the player. */
  durationMs: number | null;
  content: ReactNode;
}

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Counts from 0 to `target`, easing out. Screen readers get the final value. */
function useCountUp(target: number, duration = 1700, startDelay = 350) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (
      target <= 0 ||
      prefersReducedMotion() ||
      typeof requestAnimationFrame !== "function"
    ) {
      setValue(target);
      return;
    }
    let frame = 0;
    const begin = performance.now() + startDelay;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - begin) / duration));
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration, startDelay, target]);
  return value;
}

function CountUp({
  value,
  format,
}: {
  value: number;
  format: (value: number) => string;
}) {
  const shown = useCountUp(value);
  return (
    <span>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/** One story's words: a line, the big thing, and what it means. */
function Slide({
  lead,
  hero,
  fit,
  unit,
  caption,
  chart,
  children,
}: {
  lead?: string;
  hero?: ReactNode;
  /** The hero as plain text, so it can be sized to fit on one line. */
  fit?: string;
  unit?: string;
  caption?: ReactNode;
  /** The scene's data as a flat picture, for browsers without 3D. */
  chart?: ReactNode;
  children?: ReactNode;
}) {
  const Hero = lead ? "p" : "h2";
  return (
    <div className="wr-copy">
      {lead && <h2 className="wr-lead wr-in">{lead}</h2>}
      {hero !== undefined && (
        <Hero
          className="wr-hero wr-pop"
          style={
            {
              ...delay(160),
              "--letters": Math.max(3, fit?.length ?? 6),
            } as CSSProperties
          }
        >
          {hero}
        </Hero>
      )}
      {unit && (
        <p className="wr-unit wr-in" style={delay(300)}>
          {unit}
        </p>
      )}
      {children}
      {chart && <div className="wr-chart">{chart}</div>}
      {caption && (
        <p className="wr-caption wr-in" style={delay(700)}>
          {caption}
        </p>
      )}
    </div>
  );
}

function Bars({
  values,
  best,
  label,
}: {
  values: number[];
  best: number;
  label: (index: number) => string;
}) {
  const max = Math.max(1, ...values);
  return (
    <ul className="wr-bars">
      {values.map((value, i) => (
        <li key={i} data-best={i === best || undefined}>
          <i style={{ height: `${Math.max(3, (value / max) * 100)}%` }} />
          {label(i)}
        </li>
      ))}
    </ul>
  );
}

/** GitHub-style contribution grid, one square a day. */
export function ContributionGrid({
  levels,
  year,
  color,
  cell = 5,
}: {
  levels: string;
  year: number;
  color: string;
  cell?: number;
}) {
  const offset = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const cells = [
    ...Array.from({ length: offset }, () => "-"),
    ...levels.split(""),
  ];
  const strength = [0, 35, 55, 78, 100];
  return (
    <div
      aria-hidden="true"
      style={{
        display: "grid",
        gridAutoFlow: "column",
        gap: 1,
        gridTemplateRows: `repeat(7, ${cell}px)`,
        gridAutoColumns: `${cell}px`,
      }}
    >
      {cells.map((level, index) => (
        <span
          key={index}
          style={{
            background:
              level === "-"
                ? "transparent"
                : level === "0"
                  ? "#1b1e2a"
                  : `color-mix(in srgb, ${color} ${strength[Number(level)]}%, #0a0c14)`,
          }}
        />
      ))}
    </div>
  );
}

function clockMood(hour: number) {
  if (hour >= 5 && hour < 9) return "early" as const;
  if (hour >= 9 && hour < 18) return "day" as const;
  if (hour >= 18 && hour < 22) return "evening" as const;
  return "night" as const;
}

export function buildStories(stats: WrappedStats, h: StoryHelpers): Story[] {
  const { t, formatNumber } = h;
  const s = (key: string, values?: Record<string, string | number>) =>
    t(`stories.slides.${key}`, values);

  const monthly = stats.monthlyContributions ?? [];
  const weekdays = stats.weekdayContributions ?? [];
  const hours = stats.hourCounts ?? [];
  const bestMonth =
    monthly.length && stats.mostProductiveMonth.commits > 0
      ? monthly.indexOf(Math.max(...monthly))
      : -1;
  const weekdayTotal = weekdays.reduce((sum, n) => sum + n, 0);
  const bestDay =
    weekdayTotal > 0 ? weekdays.indexOf(Math.max(...weekdays)) : -1;
  const perDay =
    stats.activeDays > 0
      ? Math.max(1, Math.round(stats.totalCommits / stats.activeDays))
      : 0;
  const peak = stats.peakCodingHour.hour;
  const mood = peak === null ? null : clockMood(peak);
  const repoKnown =
    stats.mostContributedRepo.name !== "No public repository" &&
    stats.mostContributedRepo.name !== "No repository data";
  const [repoOwner, ...repoRest] = stats.mostContributedRepo.name.split("/");
  const repoName = repoRest.join("/") || repoOwner;
  const [topLanguage, ...otherLanguages] = stats.topLanguages;

  const stories: Story[] = [
    {
      id: "hello",
      color: "#ffbe2e",
      durationMs: 5000,
      content: (
        <Slide
          hero={
            stats.username.length > 18
              ? s("hello.title", { username: stats.username })
              : // A name of normal length never breaks at its hyphen.
                s("hello.title", { username: stats.username })
                  .split(" ")
                  .map((word, i) => (
                    <Fragment key={i}>
                      <span className="wr-word">{word}</span>{" "}
                    </Fragment>
                  ))
          }
          fit={`@${stats.username}`}
          caption={s("hello.body", { year: String(stats.year) })}
        />
      ),
    },
    {
      id: "commits",
      color: "#ffbe2e",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("commits.lead")}
          hero={<CountUp value={stats.totalCommits} format={formatNumber} />}
          fit={formatNumber(stats.totalCommits)}
          unit={s("commits.unit")}
          caption={
            stats.totalCommits > 0
              ? s("commits.caption", { perDay: formatNumber(perDay) })
              : s("commits.captionNone")
          }
        />
      ),
    },
    {
      id: "days",
      color: "#2fdc6c",
      durationMs: 7500,
      content: (
        <Slide
          lead={s("days.lead")}
          hero={<CountUp value={stats.activeDays} format={formatNumber} />}
          fit={formatNumber(stats.activeDays)}
          unit={s("days.unit")}
          chart={
            stats.dailyLevels && (
              <ContributionGrid
                levels={stats.dailyLevels}
                year={stats.year}
                color="#2fdc6c"
              />
            )
          }
          caption={s("days.caption")}
        />
      ),
    },
    {
      id: "streak",
      color: "#ff7a2b",
      durationMs: 7500,
      content: (
        <Slide
          lead={s("streak.lead")}
          hero={<CountUp value={stats.longestStreak} format={formatNumber} />}
          fit={formatNumber(stats.longestStreak)}
          unit={s("streak.unit")}
          caption={
            stats.longestStreak >= 7
              ? s("streak.caption")
              : s("streak.captionShort")
          }
        />
      ),
    },
    {
      id: "month",
      color: "#5c93ff",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("month.lead")}
          hero={bestMonth >= 0 ? h.formatMonth(bestMonth) : undefined}
          fit={bestMonth >= 0 ? h.formatMonth(bestMonth) : undefined}
          chart={
            bestMonth >= 0 && (
              <Bars
                values={monthly}
                best={bestMonth}
                label={(i) => h.formatMonth(i, "narrow")}
              />
            )
          }
          caption={
            bestMonth >= 0
              ? s("month.caption", {
                  count: formatNumber(stats.mostProductiveMonth.commits),
                  month: h.formatMonth(bestMonth),
                })
              : s("month.empty")
          }
        />
      ),
    },
  ];

  if (weekdays.length === 7) {
    stories.push({
      id: "weekday",
      color: "#bd7bff",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("weekday.lead")}
          hero={bestDay >= 0 ? h.formatWeekday(bestDay) : undefined}
          fit={bestDay >= 0 ? h.formatWeekday(bestDay) : undefined}
          chart={
            bestDay >= 0 && (
              <Bars
                values={weekdays}
                best={bestDay}
                label={(i) => h.formatWeekday(i).slice(0, 2)}
              />
            )
          }
          caption={
            bestDay >= 0
              ? s("weekday.caption", {
                  share: formatNumber(
                    Math.round((weekdays[bestDay] / weekdayTotal) * 100)
                  ),
                })
              : s("weekday.empty")
          }
        />
      ),
    });
  }

  stories.push(
    {
      id: "languages",
      color: topLanguage ? vivid(languageColor(topLanguage.name)) : "#22d8ff",
      durationMs: 7500,
      content: (
        <Slide
          lead={s("languages.lead")}
          hero={topLanguage?.name}
          fit={topLanguage?.name}
          unit={
            topLanguage ? `${formatNumber(topLanguage.percentage)}%` : undefined
          }
          caption={topLanguage ? s("languages.caption") : s("languages.empty")}
        >
          {topLanguage && (
            <ul className="wr-langs wr-in" style={delay(450)}>
              {otherLanguages.map((language) => (
                <li
                  key={language.name}
                  style={
                    {
                      "--lang": vivid(languageColor(language.name)),
                    } as CSSProperties
                  }
                >
                  <b>{language.name}</b> {formatNumber(language.percentage)}%
                </li>
              ))}
              {/* Raised above the tap zones so the (i) can be pressed. */}
              <li
                className="wr-info"
                style={
                  {
                    "--level-c": vivid(languageColor(topLanguage.name)),
                  } as CSSProperties
                }
              >
                <LanguageShareInfo
                  tone="cabinet"
                  side="top"
                  year={stats.year}
                />
              </li>
            </ul>
          )}
        </Slide>
      ),
    },
    {
      id: "prs",
      color: "#c98bff",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("prs.lead")}
          hero={<CountUp value={stats.prsMerged} format={formatNumber} />}
          fit={formatNumber(stats.prsMerged)}
          unit={s("prs.unit")}
          caption={
            stats.prsMerged > 0 ? s("prs.caption") : s("prs.captionNone")
          }
        />
      ),
    },
    {
      id: "repo",
      color: "#22d8ff",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("repo.lead")}
          hero={
            repoKnown
              ? repoName
              : h.formatRepoName(stats.mostContributedRepo.name)
          }
          fit={repoKnown ? repoName : "private repository"}
          unit={
            repoKnown
              ? s("repo.caption", {
                  commits: formatNumber(stats.mostContributedRepo.commits),
                })
              : undefined
          }
          caption={repoKnown ? `@${repoOwner}` : s("repo.empty")}
        />
      ),
    },
    {
      id: "clock",
      color: mood === "early" || mood === "day" ? "#ffbe2e" : "#9db4ff",
      durationMs: 6500,
      content: (
        <Slide
          lead={s("clock.lead")}
          hero={
            peak !== null ? h.formatPeakHour(stats.peakCodingHour) : undefined
          }
          fit={
            peak !== null ? h.formatPeakHour(stats.peakCodingHour) : undefined
          }
          chart={
            peak !== null &&
            hours.length > 0 && (
              <Bars
                values={hours}
                best={peak}
                label={(i) => (i % 6 === 0 ? String(i) : "")}
              />
            )
          }
          caption={mood ? s(`clock.${mood}`) : s("clock.sparse")}
        />
      ),
    }
  );

  if (h.persona) {
    stories.push({
      id: "persona",
      color: personaColor(stats.personality.id),
      durationMs: 8500,
      content: (
        <Slide
          lead={s("persona.lead")}
          hero={h.persona.name}
          fit={longestWord(h.persona.name)}
          unit={h.persona.description}
          caption={h.persona.reason}
        />
      ),
    });
  }

  return stories;
}

const longestWord = (text: string) =>
  text.split(" ").reduce((a, b) => (b.length > a.length ? b : a), "");

const PERSONA_COLORS: Record<string, string> = {
  weekend_warrior: "#ff7a2b",
  night_architect: "#a78bff",
  sprint_builder: "#ffd21a",
  silent_architect: "#22d8ff",
  consistency_monk: "#2fdc6c",
};

/** The colour a class wears in its story and on the share card. */
export const personaColor = (id: string | undefined) =>
  PERSONA_COLORS[id ?? ""] ?? "#ff5fae";
