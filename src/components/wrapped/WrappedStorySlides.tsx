"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { WrappedStats } from "@/lib/wrapped";
import { languageColor } from "@/lib/language-colors";
import PixelSprite from "@/components/buddy/PixelSprite";
import PixelArt, { type PixelIconName } from "@/components/pixel/PixelArt";
import LanguageShareInfo from "@/components/LanguageShareInfo";

type Translate = (
  key: string,
  values?: Record<string, string | number>
) => string;

export interface StoryHelpers {
  t: Translate;
  formatNumber: (value: number) => string;
  /** Month name for a 0-based month index. */
  formatMonth: (month: number, style?: "long" | "narrow") => string;
  /** Weekday name for a 0-based index, Sunday first. */
  formatWeekday: (day: number) => string;
  formatPeakHour: (peak: WrappedStats["peakCodingHour"]) => string;
  formatRepoName: (name: string) => string;
  persona: { name: string; description: string; reason: string } | null;
}

export interface Story {
  id: string;
  /** Background and text colour of the whole frame. */
  bg: string;
  fg: string;
  /** Auto-advance time; null waits for the player. */
  durationMs: number | null;
  content: ReactNode;
}

const INK = "#05070f";
const PAPER = "#ffffff";

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Counts from 0 to `target`, easing out. Screen readers get the final value. */
function useCountUp(target: number, duration = 1400, startDelay = 250) {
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
  className = "",
}: {
  value: number;
  format: (value: number) => string;
  className?: string;
}) {
  const shown = useCountUp(value);
  return (
    <span className={className}>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/** The shared skeleton: eyebrow, lead line, hero, visual, caption. */
function Slide({
  eyebrow,
  lead,
  leadClassName,
  hero,
  unit,
  visual,
  caption,
  background,
  fit,
}: {
  eyebrow: string;
  lead?: ReactNode;
  leadClassName?: string;
  hero?: ReactNode;
  unit?: string;
  visual?: ReactNode;
  caption?: ReactNode;
  background?: ReactNode;
  /** The hero as plain text, so it can be sized to fit on one line. */
  fit?: string;
}) {
  // Silkscreen glyphs are about 0.7em wide; the frame is the size container.
  const heroSize = fit
    ? `clamp(28px, calc((100cqw - 64px) / ${(Math.max(3, fit.length) * 0.72).toFixed(2)}), 104px)`
    : undefined;
  return (
    <div className="relative flex h-full flex-col overflow-hidden px-6 pb-12 pt-20 sm:px-8">
      {background && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          {background}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col justify-center">
        <p className="story-in font-pixel text-[11px] uppercase tracking-[0.22em] opacity-80">
          ▲ {eyebrow}
        </p>
        {lead && (
          <h2
            className={`story-in mt-3 font-display font-extrabold leading-[1.08] ${leadClassName ?? "text-[28px] sm:text-[32px]"}`}
            style={{
              ...delay(120),
              ...(leadClassName ? { overflowWrap: "anywhere" } : {}),
            }}
          >
            {lead}
          </h2>
        )}
        {hero !== undefined && (
          <div className="story-pop mt-4" style={delay(260)}>
            <div
              className="whitespace-nowrap font-pixel text-[clamp(48px,19cqw,104px)] leading-[0.95]"
              style={heroSize ? { fontSize: heroSize } : undefined}
            >
              {hero}
            </div>
            {unit && (
              <p className="mt-2 font-pixel text-base uppercase tracking-[0.12em] sm:text-lg">
                {unit}
              </p>
            )}
          </div>
        )}
        {visual && <div className="mt-6 min-h-0">{visual}</div>}
        {caption && (
          <p
            className="story-in mt-8 text-lg font-semibold leading-snug"
            style={delay(900)}
          >
            {caption}
          </p>
        )}
      </div>
    </div>
  );
}

/** Pickups falling behind a number. Decorative only. */
function Rain({ icon, count = 10 }: { icon: PixelIconName; count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="story-rain story-anim absolute top-0 opacity-70"
          style={
            {
              left: `${(index * 37 + 7) % 92}%`,
              "--d": `${(index * 410) % 2400}ms`,
              "--t": `${2.2 + (index % 4) * 0.45}s`,
            } as CSSProperties
          }
        >
          <PixelArt icon={icon} scale={3 + (index % 3)} />
        </span>
      ))}
    </>
  );
}

const CONFETTI_COLORS = [
  "#f2c14e",
  "#6ba8ff",
  "#34d399",
  "#05070f",
  "#ffffff",
  "#fb923c",
];

function Confetti() {
  return (
    <>
      {Array.from({ length: 22 }, (_, index) => (
        <span
          key={index}
          className="story-confetti story-anim absolute top-0 block h-2.5 w-2.5"
          style={
            {
              left: `${(index * 29 + 3) % 97}%`,
              background: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
              "--d": `${(index * 230) % 2600}ms`,
              "--t": `${2.2 + (index % 5) * 0.35}s`,
            } as CSSProperties
          }
        />
      ))}
    </>
  );
}

function Stars() {
  return (
    <>
      {Array.from({ length: 28 }, (_, index) => (
        <span
          key={index}
          className={`absolute block h-1 w-1 bg-white ${index % 3 === 0 ? "story-blink" : ""}`}
          style={{
            left: `${(index * 53 + 11) % 97}%`,
            top: `${(index * 31 + 5) % 95}%`,
            opacity: 0.25 + (index % 4) * 0.18,
            animationDelay: `${(index * 170) % 1000}ms`,
          }}
        />
      ))}
    </>
  );
}

/** GitHub-style contribution grid; cells light up column by column. */
export function ContributionGrid({
  levels,
  year,
  color,
  animate = true,
  cell = 5,
}: {
  levels: string;
  year: number;
  color: string;
  animate?: boolean;
  cell?: number;
}) {
  const offset = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const cells = [
    ...Array.from({ length: offset }, () => "-"),
    ...levels.split(""),
  ];
  const alpha = ["0.10", "0.35", "0.55", "0.78", "1"];
  return (
    <div
      aria-hidden="true"
      className="grid grid-flow-col gap-[1px]"
      style={{
        gridTemplateRows: `repeat(7, ${cell}px)`,
        gridAutoColumns: `${cell}px`,
      }}
    >
      {cells.map((level, index) => (
        <span
          key={index}
          className={animate && level !== "-" ? "story-cell" : undefined}
          style={{
            ...(animate ? delay(Math.floor(index / 7) * 22) : {}),
            background:
              level === "-"
                ? "transparent"
                : level === "0"
                  ? "rgba(255,255,255,0.08)"
                  : `color-mix(in srgb, ${color} ${Number(alpha[Number(level)]) * 100}%, transparent)`,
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
  const bestMonthIndex = monthly.length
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
  const night = mood === "evening" || mood === "night";
  const repoKnown =
    stats.mostContributedRepo.name !== "No public repository" &&
    stats.mostContributedRepo.name !== "No repository data";
  const [repoOwner, ...repoRest] = stats.mostContributedRepo.name.split("/");
  const repoName = repoRest.join("/") || repoOwner;

  const stories: Story[] = [
    {
      id: "hello",
      bg: INK,
      fg: PAPER,
      durationMs: 4500,
      content: (
        <Slide
          eyebrow={s("hello.eyebrow")}
          background={<Stars />}
          lead={s("hello.title", { username: stats.username })}
          leadClassName="text-[clamp(20px,6cqw,32px)]"
          visual={
            <div className="flex h-full flex-col items-center justify-center gap-6">
              <span className="story-pop story-bob" style={delay(300)}>
                <PixelSprite frame="jump" scale={9} />
              </span>
              <p className="story-in font-pixel text-5xl" style={delay(500)}>
                {stats.year}
              </p>
            </div>
          }
          caption={s("hello.body", { year: String(stats.year) })}
        />
      ),
    },
    {
      id: "commits",
      bg: "#f2c14e",
      fg: INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("commits.eyebrow")}
          background={<Rain icon="coin" />}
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
      bg: "#0b1024",
      fg: PAPER,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("days.eyebrow")}
          lead={s("days.lead")}
          hero={<CountUp value={stats.activeDays} format={formatNumber} />}
          fit={formatNumber(stats.activeDays)}
          unit={s("days.unit")}
          visual={
            stats.dailyLevels ? (
              <div className="story-in overflow-hidden" style={delay(400)}>
                <ContributionGrid
                  levels={stats.dailyLevels}
                  year={stats.year}
                  color="#34d399"
                />
              </div>
            ) : undefined
          }
          caption={s("days.caption")}
        />
      ),
    },
    {
      id: "streak",
      bg: "#fb923c",
      fg: INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("streak.eyebrow")}
          lead={s("streak.lead")}
          hero={
            <>
              <span className="text-[0.5em]">×</span>
              <CountUp value={stats.longestStreak} format={formatNumber} />
            </>
          }
          fit={`×${formatNumber(stats.longestStreak)}`}
          unit={s("streak.unit")}
          visual={
            <div aria-hidden="true" className="grid grid-cols-10 gap-1.5">
              {Array.from(
                { length: Math.min(40, Math.max(1, stats.longestStreak)) },
                (_, index) => (
                  <span
                    key={index}
                    className="story-pop block aspect-square"
                    style={{
                      ...delay(400 + index * 40),
                      background: index % 5 === 4 ? INK : "rgba(5,7,15,0.55)",
                    }}
                  />
                )
              )}
            </div>
          }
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
      bg: "#6ba8ff",
      fg: INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("month.eyebrow")}
          lead={s("month.lead")}
          hero={
            stats.mostProductiveMonth.commits > 0 && bestMonthIndex >= 0
              ? h.formatMonth(bestMonthIndex)
              : undefined
          }
          fit={bestMonthIndex >= 0 ? h.formatMonth(bestMonthIndex) : undefined}
          visual={
            monthly.length === 12 && stats.mostProductiveMonth.commits > 0 ? (
              <div aria-hidden="true" className="flex h-56 items-end gap-1.5">
                {monthly.map((count, index) => {
                  const best = index === bestMonthIndex;
                  return (
                    <div
                      key={index}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                    >
                      {best && (
                        <span className="story-bob">
                          <PixelArt icon="star" scale={3} />
                        </span>
                      )}
                      <span
                        className="story-grow block w-full"
                        style={{
                          ...delay(300 + index * 60),
                          height: `${Math.max(4, (count / Math.max(...monthly)) * 100)}%`,
                          background: best ? INK : "rgba(5,7,15,0.3)",
                        }}
                      />
                      <span className="font-pixel text-[10px]">
                        {h.formatMonth(index, "narrow")}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : undefined
          }
          caption={
            stats.mostProductiveMonth.commits > 0 && bestMonthIndex >= 0
              ? s("month.caption", {
                  count: formatNumber(stats.mostProductiveMonth.commits),
                  month: h.formatMonth(bestMonthIndex),
                })
              : s("month.empty")
          }
        />
      ),
    },
  ];

  if (weekdays.length === 7) {
    const max = Math.max(...weekdays);
    stories.push({
      id: "weekday",
      bg: "#c77dff",
      fg: INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("weekday.eyebrow")}
          lead={s("weekday.lead")}
          visual={
            bestDay >= 0 ? (
              <ul className="space-y-1.5">
                {[1, 2, 3, 4, 5, 6, 0].map((day, index) => {
                  const best = day === bestDay;
                  return (
                    <li
                      key={day}
                      className={`story-in relative flex items-center justify-between overflow-hidden px-3 py-1.5 font-pixel uppercase ${
                        best
                          ? "text-lg text-white sm:text-xl"
                          : "text-sm opacity-60"
                      }`}
                      style={delay(250 + index * 90)}
                    >
                      <span
                        aria-hidden="true"
                        className="story-grow-x absolute inset-y-0 left-0"
                        style={{
                          ...delay(400 + index * 90),
                          width: `${max > 0 ? Math.max(6, (weekdays[day] / max) * 100) : 6}%`,
                          background: best ? INK : "rgba(5,7,15,0.22)",
                        }}
                      />
                      <span className="relative">{h.formatWeekday(day)}</span>
                      {best && (
                        <span className="relative story-bob">
                          <PixelArt icon="heart" scale={3} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : undefined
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

  const [topLanguage, ...otherLanguages] = stats.topLanguages;
  stories.push({
    id: "languages",
    bg: INK,
    fg: PAPER,
    durationMs: 7000,
    content: (
      <Slide
        eyebrow={s("languages.eyebrow")}
        lead={s("languages.lead")}
        visual={
          topLanguage ? (
            <div className="space-y-4">
              <div
                className="story-flip border-4 p-4"
                style={{
                  ...delay(250),
                  borderColor: languageColor(topLanguage.name),
                  boxShadow: `6px 6px 0 0 ${languageColor(topLanguage.name)}`,
                }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className="font-pixel text-4xl"
                    style={{ color: languageColor(topLanguage.name) }}
                  >
                    1
                  </span>
                  <span className="font-pixel text-sm">
                    {formatNumber(topLanguage.percentage)}%
                  </span>
                </div>
                <p className="mt-2 break-words font-pixel text-3xl uppercase">
                  {topLanguage.name}
                </p>
              </div>
              <ul className="space-y-3">
                {otherLanguages.map((language, index) => (
                  <li
                    key={language.name}
                    className="story-in"
                    style={delay(700 + index * 120)}
                  >
                    <div className="flex items-baseline justify-between font-pixel text-sm uppercase">
                      <span>
                        {index + 2}. {language.name}
                      </span>
                      <span className="opacity-70">
                        {formatNumber(language.percentage)}%
                      </span>
                    </div>
                    <div className="mt-1 h-2.5 bg-white/10">
                      <div
                        className="story-grow-x h-full"
                        style={{
                          ...delay(800 + index * 120),
                          width: `${Math.max(3, language.percentage)}%`,
                          background: languageColor(language.name),
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              {/* Raised above the tap zones so the (i) can be pressed. */}
              <div
                className="story-in relative z-30 flex justify-end"
                style={
                  {
                    ...delay(1000),
                    "--level-c": languageColor(topLanguage.name),
                  } as CSSProperties
                }
              >
                <LanguageShareInfo
                  tone="cabinet"
                  side="top"
                  year={stats.year}
                />
              </div>
            </div>
          ) : undefined
        }
        caption={topLanguage ? s("languages.caption") : s("languages.empty")}
      />
    ),
  });

  stories.push(
    {
      id: "prs",
      bg: "#34d399",
      fg: INK,
      durationMs: 6000,
      content: (
        <Slide
          eyebrow={s("prs.eyebrow")}
          background={
            stats.prsMerged > 0 ? <Rain icon="gem" count={8} /> : undefined
          }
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
      bg: "#22d3ee",
      fg: INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("repo.eyebrow")}
          lead={s("repo.lead")}
          visual={
            <div
              className="story-flip border-4 border-[#05070f] bg-[#05070f] p-4 text-white shadow-[6px_6px_0_0_rgba(5,7,15,0.35)]"
              style={delay(300)}
            >
              <p className="font-pixel text-[11px] text-[#34d399]">
                $ git push origin main
              </p>
              {repoKnown ? (
                <>
                  <p className="mt-4 break-all font-pixel text-sm text-white/60">
                    {repoOwner}/
                  </p>
                  <p className="mt-1 break-all font-pixel text-3xl uppercase leading-tight text-[#22d3ee]">
                    {repoName}
                    <span className="story-blink">_</span>
                  </p>
                </>
              ) : (
                <p className="mt-4 font-pixel text-base">
                  {h.formatRepoName(stats.mostContributedRepo.name)}
                </p>
              )}
            </div>
          }
          caption={
            repoKnown
              ? s("repo.caption", {
                  commits: formatNumber(stats.mostContributedRepo.commits),
                })
              : s("repo.empty")
          }
        />
      ),
    },
    {
      id: "clock",
      bg: night ? "#1a1446" : "#a3e635",
      fg: night ? PAPER : INK,
      durationMs: 6500,
      content: (
        <Slide
          eyebrow={s("clock.eyebrow")}
          background={night ? <Stars /> : undefined}
          lead={s("clock.lead")}
          visual={
            peak !== null ? (
              <div className="flex h-full items-center justify-center">
                <div
                  className="story-pop relative aspect-square w-[min(72%,260px)]"
                  style={delay(250)}
                >
                  {Array.from({ length: 24 }, (_, hour) => {
                    const max = Math.max(1, ...hours);
                    const size = 8 + ((hours[hour] ?? 0) / max) * 16;
                    const isPeak = hour === peak;
                    return (
                      <span
                        key={hour}
                        aria-hidden="true"
                        className="story-cell absolute block"
                        style={{
                          ...delay(350 + hour * 35),
                          width: size,
                          height: size,
                          margin: -size / 2,
                          left: `${50 + Math.sin((hour * Math.PI) / 12) * 44}%`,
                          top: `${50 - Math.cos((hour * Math.PI) / 12) * 44}%`,
                          background: isPeak
                            ? night
                              ? "#f2c14e"
                              : INK
                            : "currentColor",
                          opacity: isPeak
                            ? 1
                            : 0.25 + ((hours[hour] ?? 0) / max) * 0.5,
                        }}
                      />
                    );
                  })}
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="story-bob">
                      <PixelArt icon={night ? "star" : "coin"} scale={4} />
                    </span>
                    <p className="mt-2 font-pixel text-[clamp(28px,9vw,44px)]">
                      {h.formatPeakHour(stats.peakCodingHour)}
                    </p>
                  </div>
                </div>
              </div>
            ) : undefined
          }
          caption={mood ? s(`clock.${mood}`) : s("clock.sparse")}
        />
      ),
    }
  );

  if (h.persona) {
    stories.push({
      id: "persona",
      bg: "#f472b6",
      fg: INK,
      durationMs: 8000,
      content: (
        <div className="story-shake h-full" style={delay(700)}>
          <Slide
            eyebrow={s("persona.eyebrow")}
            background={<Confetti />}
            lead={s("persona.lead")}
            visual={
              <div
                className="story-flip border-4 border-[#05070f] bg-white p-5 text-[#05070f] shadow-[8px_8px_0_0_#05070f]"
                style={delay(400)}
              >
                <div className="flex items-start justify-between gap-3">
                  <PixelSprite frame="jump" scale={5} />
                  <span className="text-4xl" aria-hidden="true">
                    {stats.personality.icon}
                  </span>
                </div>
                <p className="mt-4 font-pixel text-[clamp(24px,8vw,34px)] uppercase leading-tight">
                  {h.persona.name}
                </p>
                <p className="mt-3 text-base font-semibold">
                  {h.persona.description}
                </p>
                <p className="mt-2 text-sm opacity-75">{h.persona.reason}</p>
              </div>
            }
          />
        </div>
      ),
    });
  }

  return stories;
}
