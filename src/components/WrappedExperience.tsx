"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import type { WrappedPersonality, WrappedStats } from "@/lib/wrapped";
import PixelSprite from "@/components/buddy/PixelSprite";
import PixelArt, { type PixelIconName } from "@/components/pixel/PixelArt";
import PixelLoader from "@/components/buddy/PixelLoader";
import LanguageShareInfo from "@/components/LanguageShareInfo";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** One colour per level, from the HUD palette. */
const LEVEL_COLORS = [
  "#6ba8ff",
  "#fb923c",
  "#f2c14e",
  "#22d3ee",
  "#c77dff",
  "#34d399",
  "#f472b6",
  "#a3e635",
];

const ENGLISH_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const KNOWN_PERSONAS = new Set([
  "weekend_warrior",
  "night_architect",
  "sprint_builder",
  "silent_architect",
  "consistency_monk",
]);

function buildYearOptions() {
  const currentYear = new Date().getFullYear();
  const years: number[] = [];
  for (
    let year = currentYear;
    year >= Math.max(2008, currentYear - 8);
    year -= 1
  ) {
    years.push(year);
  }
  return years;
}

function getOgImageUrl(stats: WrappedStats) {
  const params = new URLSearchParams({
    username: stats.username,
    year: String(stats.year),
    commits: String(stats.totalCommits),
    streak: String(stats.longestStreak),
    prs: String(stats.prsMerged),
    days: String(stats.activeDays),
    language: stats.topLanguages[0]?.name ?? "Code",
    repo: stats.mostContributedRepo.name,
  });

  return `/api/wrapped/og?${params.toString()}`;
}

interface Slide {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  metric: string;
  /** Pixel pickup shown on the slide; the persona slide shows Bit instead. */
  icon?: PixelIconName;
}

export default function WrappedExperience() {
  const t = useTranslations("wrapped");
  const locale = useLocale();
  const years = useMemo(buildYearOptions, []);
  const [selectedYear, setSelectedYear] = useState<number>(
    years[0] ?? new Date().getFullYear()
  );
  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [slide, setSlide] = useState(0);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [origin, setOrigin] = useState("");

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale),
    [locale]
  );
  const monthFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }),
    [locale]
  );
  const hourFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" }),
    [locale]
  );
  const hour24Formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
      }),
    [locale]
  );

  const formatNumber = useCallback(
    (value: number) => numberFormatter.format(value),
    [numberFormatter]
  );

  const formatMonthName = useCallback(
    (monthName: string, year: number) => {
      const monthIndex = ENGLISH_MONTHS.indexOf(monthName);
      if (monthIndex === -1) return monthName;
      return monthFormatter.format(new Date(Date.UTC(year, monthIndex, 1)));
    },
    [monthFormatter]
  );

  const formatPeakHour = useCallback(
    (peakCodingHour: WrappedStats["peakCodingHour"]) => {
      if (peakCodingHour.hour === null) {
        return t("noPeakHour");
      }
      const date = new Date(Date.UTC(2026, 0, 1, peakCodingHour.hour, 0, 0));
      const shortHour = hourFormatter.format(date);
      // 24-hour locales (e.g. es, pt-BR) format `{ hour: "numeric" }` as bare digits ("22");
      // include `:00` so the slide heading and mini-stat read clearly as a clock time ("22:00").
      return /^\d{1,2}$/.test(shortHour.trim())
        ? hour24Formatter.format(date)
        : shortHour;
    },
    [hour24Formatter, hourFormatter, t]
  );

  const formatRepoName = useCallback(
    (name: string) => {
      if (name === "No public repository") return t("noPublicRepo");
      if (name === "No repository data") return t("noRepoData");
      return name;
    },
    [t]
  );

  const resolvePersona = useCallback(
    (personality: WrappedPersonality, currentStats: WrappedStats) => {
      if (!KNOWN_PERSONAS.has(personality.id)) {
        return {
          name: personality.name,
          description: personality.description,
          reason: personality.reason,
        };
      }

      const id = personality.id as
        | "weekend_warrior"
        | "night_architect"
        | "sprint_builder"
        | "silent_architect"
        | "consistency_monk";
      const name = t(`personas.${id}.name`);
      const description = t(`personas.${id}.description`);

      let reason = personality.reason;
      if (id === "weekend_warrior") {
        const match = personality.reason.match(/(\d+)/);
        if (match) {
          reason = t("personas.weekend_warrior.reason", {
            percent: formatNumber(Number(match[1])),
          });
        }
      } else if (id === "night_architect") {
        reason = t("personas.night_architect.reason");
      } else if (id === "sprint_builder") {
        const match = personality.reason.match(/(\d+)/);
        if (match) {
          reason = t("personas.sprint_builder.reason", {
            commits: formatNumber(Number(match[1])),
          });
        }
      } else if (id === "silent_architect") {
        reason = t("personas.silent_architect.reason");
      } else if (id === "consistency_monk") {
        if (currentStats.longestStreak > 21) {
          reason = t("personas.consistency_monk.reasonStreak", {
            days: formatNumber(currentStats.longestStreak),
          });
        } else if (currentStats.activeDays > 100) {
          reason = t("personas.consistency_monk.reasonDays", {
            days: formatNumber(currentStats.activeDays),
          });
        } else {
          reason = t("personas.consistency_monk.reasonSteady");
        }
      }

      return { name, description, reason };
    },
    [formatNumber, t]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedYear = Number(params.get("year"));
    if (!Number.isNaN(requestedYear) && years.includes(requestedYear)) {
      setSelectedYear(requestedYear);
    }
    setOrigin(window.location.origin);
  }, [years]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setHasError(false);
    setSlide(0);

    fetch(`/api/wrapped?year=${selectedYear}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error("Failed to load wrapped data");
        }
        return res.json();
      })
      .then((data: WrappedStats) => {
        if (
          !data ||
          !Array.isArray(data.topLanguages) ||
          !data.mostContributedRepo
        ) {
          throw new Error("Unexpected wrapped payload");
        }
        setStats(data);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setHasError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedYear, reloadKey]);

  const slides = useMemo<Slide[]>(() => {
    if (!stats) return [];

    const languages =
      stats.topLanguages.length > 0
        ? stats.topLanguages
            .map(
              (language) =>
                `${language.name} ${formatNumber(language.percentage)}%`
            )
            .join(" / ")
        : t("slides.languages.emptyBody");

    const formattedPeakHour = formatPeakHour(stats.peakCodingHour);
    const personaCopy = stats.personality
      ? resolvePersona(stats.personality, stats)
      : null;

    return [
      {
        id: "recap",
        eyebrow: t("slides.recap.eyebrow", { year: String(stats.year) }),
        title: t("slides.recap.title", {
          commits: formatNumber(stats.totalCommits),
        }),
        body: t("slides.recap.body", {
          days: formatNumber(stats.activeDays),
        }),
        metric: t("slides.recap.metric"),
        icon: "coin",
      },
      {
        id: "consistency",
        eyebrow: t("slides.consistency.eyebrow"),
        title: t("slides.consistency.title", {
          days: formatNumber(stats.longestStreak),
        }),
        body: t("slides.consistency.body"),
        metric: t("slides.consistency.metric"),
        icon: "heart",
      },
      {
        id: "bestMonth",
        eyebrow: t("slides.bestMonth.eyebrow"),
        title:
          stats.mostProductiveMonth.commits > 0
            ? formatMonthName(stats.mostProductiveMonth.name, stats.year)
            : t("slides.bestMonth.emptyTitle"),
        body:
          stats.mostProductiveMonth.commits > 0
            ? t("slides.bestMonth.body", {
                commits: formatNumber(stats.mostProductiveMonth.commits),
              })
            : t("slides.bestMonth.emptyBody"),
        metric: t("slides.bestMonth.metric"),
        icon: "star",
      },
      {
        id: "languages",
        eyebrow: t("slides.languages.eyebrow"),
        title: stats.topLanguages[0]?.name ?? t("slides.languages.emptyTitle"),
        body: languages,
        metric: t("slides.languages.metric"),
        icon: "gem",
      },
      {
        id: "pullRequests",
        eyebrow: t("slides.pullRequests.eyebrow"),
        title: t("slides.pullRequests.title", {
          prs: formatNumber(stats.prsMerged),
        }),
        body: t("slides.pullRequests.body"),
        metric: t("slides.pullRequests.metric"),
        icon: "gem",
      },
      {
        id: "repository",
        eyebrow: t("slides.repository.eyebrow"),
        title: formatRepoName(stats.mostContributedRepo.name),
        body: t("slides.repository.body", {
          commits: formatNumber(stats.mostContributedRepo.commits),
        }),
        metric: t("slides.repository.metric"),
        icon: "star",
      },
      {
        id: "codingClock",
        eyebrow: t("slides.codingClock.eyebrow"),
        title: formattedPeakHour,
        body:
          stats.peakCodingHour.hour === null
            ? t("slides.codingClock.sparseBody")
            : t("slides.codingClock.body", { hour: formattedPeakHour }),
        metric: t("slides.codingClock.metric"),
        icon: "coin",
      },
      ...(stats.personality && personaCopy
        ? [
            {
              id: "persona",
              eyebrow: t("slides.persona.eyebrow"),
              title: `${stats.personality.icon} ${personaCopy.name}`,
              body: `${personaCopy.description} ${personaCopy.reason}`,
              metric: t("slides.persona.metric"),
            },
          ]
        : []),
    ];
  }, [
    formatMonthName,
    formatNumber,
    formatPeakHour,
    formatRepoName,
    resolvePersona,
    stats,
    t,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!slides.length) return;

      switch (event.key) {
        case "ArrowLeft":
          setSlide((value) => Math.max(0, value - 1));
          break;

        case "ArrowRight":
          setSlide((value) => Math.min(slides.length - 1, value + 1));
          break;

        case "Home":
          setSlide(0);
          break;

        case "End":
          setSlide(slides.length - 1);
          break;

        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [slides.length]);

  const shareUrl = origin
    ? `${origin}/wrapped?year=${selectedYear}`
    : `/wrapped?year=${selectedYear}`;
  const shareText = useMemo(() => {
    if (!stats) return t("share.fallbackText");
    const personaCopy = stats.personality
      ? resolvePersona(stats.personality, stats)
      : null;
    const persona =
      stats.personality && personaCopy
        ? t("share.personaPrefix", {
            icon: stats.personality.icon,
            name: personaCopy.name,
          })
        : "";
    return t("share.text", {
      year: String(stats.year),
      persona,
      commits: formatNumber(stats.totalCommits),
      streak: formatNumber(stats.longestStreak),
      language: stats.topLanguages[0]?.name ?? t("share.defaultLanguage"),
    });
  }, [formatNumber, resolvePersona, stats, t]);

  const twitterUrl = `https://twitter.com/intent/tweet?${new URLSearchParams({
    text: shareText,
    url: shareUrl,
  }).toString()}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams(
    { url: shareUrl }
  ).toString()}`;
  const currentSlide = slides[slide];
  const levelColor = LEVEL_COLORS[slide % LEVEL_COLORS.length];
  const isLast = slide === slides.length - 1;

  // Year in Code is deliberately an always-dark arcade cabinet (see .wrapped-screen in globals.css).
  // Light text colours (text-slate-*) are intentionally preserved across all themes for contrast on the dark background.
  return (
    <div className="wrapped-root wrapped-screen relative overflow-hidden text-slate-50">
      <div aria-hidden="true" className="px-scanlines absolute inset-0" />
      <div className="relative flex min-h-[calc(100dvh-7.5rem)] w-full flex-col px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 border-b-2 border-dashed border-white/15 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-pixel text-[10px] uppercase tracking-[0.24em] text-[#f2c14e]">
              <span className="text-[#6ba8ff]">▲</span> {t("header.eyebrow")}
            </p>
            <h1 className="mt-2 font-pixel text-2xl uppercase leading-none tracking-[0.04em] sm:text-3xl">
              {t("header.title")}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label
              className="font-pixel text-[10px] uppercase tracking-[0.16em] text-slate-400"
              htmlFor="wrapped-year"
            >
              {t("header.selectYear")}
            </label>
            <select
              id="wrapped-year"
              value={selectedYear}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              className={cn(
                nativeSelectClass,
                "h-9 border-2 px-3 font-pixel text-sm focus-visible:border-[#6ba8ff]"
              )}
            >
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>
        </header>

        {loading ? (
          <section className="grid flex-1 place-items-center py-10">
            <PixelLoader label={t("loading")} />
          </section>
        ) : hasError ? (
          <section className="grid flex-1 place-items-center py-16">
            <div className="max-w-xl border-2 border-destructive/50 bg-destructive/10 p-6 text-center">
              <p className="font-pixel text-[10px] uppercase tracking-[0.2em] text-rose-300">
                {t("error.eyebrow")}
              </p>
              <h2 className="mt-2 font-pixel text-xl uppercase">
                {t("error.title")}
              </h2>
              <p className="mt-3 text-sm text-rose-100">{t("error.message")}</p>
              <button
                type="button"
                onClick={() => setReloadKey((value) => value + 1)}
                className="mt-5 border-2 border-destructive bg-destructive px-4 py-2 font-pixel text-xs uppercase tracking-[0.12em] text-destructive-foreground hover:bg-destructive/90"
              >
                {t("error.retry")}
              </button>
            </div>
          </section>
        ) : stats && currentSlide ? (
          <>
            <section className="grid flex-1 items-center gap-6 py-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
              <div
                tabIndex={0}
                role="region"
                aria-label={t("regionAria")}
                className="wrapped-level relative min-h-[520px] overflow-hidden border-2 p-6 sm:p-10"
                style={{ "--level-c": levelColor } as CSSProperties}
                aria-live="polite"
              >
                {/* Segmented progress: one block per level. */}
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 flex gap-1 p-1"
                >
                  {slides.map((item, index) => (
                    <span
                      key={item.id}
                      className="h-1.5 flex-1"
                      style={{
                        background:
                          index <= slide
                            ? levelColor
                            : "rgba(255,255,255,0.12)",
                      }}
                    />
                  ))}
                </div>
                <div
                  key={currentSlide.id}
                  className="wrapped-wipe flex min-h-[450px] flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <p
                        className="font-pixel text-xs uppercase tracking-[0.2em]"
                        style={{ color: levelColor }}
                      >
                        {t("levelLabel", {
                          level: String(slide + 1).padStart(2, "0"),
                          eyebrow: currentSlide.eyebrow,
                        })}
                      </p>
                      <span
                        aria-hidden="true"
                        className="wrapped-pickup shrink-0"
                      >
                        {currentSlide.icon ? (
                          <PixelArt icon={currentSlide.icon} scale={5} />
                        ) : (
                          <PixelSprite frame="jump" scale={4} />
                        )}
                      </span>
                    </div>
                    <h2
                      className={`mt-6 max-w-3xl font-pixel uppercase leading-[1.02] text-white ${
                        currentSlide.id === "repository"
                          ? "line-clamp-3 overflow-hidden text-ellipsis break-all text-2xl sm:text-3xl lg:text-4xl"
                          : "break-words text-3xl sm:text-5xl lg:text-6xl"
                      }`}
                    >
                      {currentSlide.title}
                    </h2>
                    <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-200">
                      {currentSlide.body}
                    </p>
                  </div>
                  <div className="relative flex flex-wrap items-end justify-between gap-4 border-t-2 border-dashed border-white/15 pt-6">
                    <div>
                      <p className="font-pixel text-[10px] uppercase tracking-[0.2em] text-slate-400">
                        {t("slideCounter", {
                          current: formatNumber(slide + 1),
                          total: formatNumber(slides.length),
                        })}
                      </p>
                      <p className="mt-2 flex items-center gap-2.5 text-xl font-bold text-slate-100">
                        {currentSlide.metric}
                        {currentSlide.id === "languages" &&
                          stats.topLanguages.length > 0 && (
                            <LanguageShareInfo
                              tone="cabinet"
                              side="top"
                              year={stats.year}
                            />
                          )}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSlide((value) => Math.max(0, value - 1))
                        }
                        disabled={slide === 0}
                        className="h-11 border-2 border-white/25 px-4 font-pixel text-xs uppercase tracking-[0.12em] text-white transition hover:border-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {t("previous")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSlide((value) =>
                            Math.min(slides.length - 1, value + 1)
                          )
                        }
                        disabled={isLast}
                        className="h-11 border-2 px-4 font-pixel text-xs uppercase tracking-[0.12em] text-[#05070f] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                        style={{
                          background: levelColor,
                          borderColor: levelColor,
                        }}
                      >
                        {t("next")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <aside className="space-y-4">
                <div className="border-2 border-white/15 bg-white/[0.04] p-5">
                  <p className="font-pixel text-[10px] uppercase tracking-[0.2em] text-[#f2c14e]">
                    {isLast
                      ? t("shareCard.stageClear")
                      : t("shareCard.yourReward")}
                  </p>
                  <h2 className="mt-1 font-pixel text-base uppercase">
                    {t("shareCard.title")}
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    {t("shareCard.description")}
                  </p>
                  <Image
                    src={getOgImageUrl(stats)}
                    alt={t("shareCard.imageAlt", {
                      year: String(stats.year),
                      username: stats.username,
                    })}
                    width={1200}
                    height={630}
                    className="mt-4 aspect-[1200/630] w-full border-2 border-white/15 object-cover"
                    unoptimized
                  />
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <a
                      href={twitterUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center justify-center border-2 border-white bg-white px-3 py-1.5 text-center font-pixel text-xs uppercase leading-tight tracking-[0.1em] text-slate-950 transition hover:border-[#f2c14e] hover:bg-[#f2c14e]"
                    >
                      {t("shareCard.shareOnX")}
                    </a>
                    <a
                      href={linkedInUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center justify-center border-2 border-white/25 px-3 py-1.5 text-center font-pixel text-xs uppercase leading-tight tracking-[0.1em] text-white transition hover:border-white"
                    >
                      {t("shareCard.linkedIn")}
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <MiniStat
                    label={t("miniStats.commits")}
                    value={formatNumber(stats.totalCommits)}
                    color="#f2c14e"
                  />
                  <MiniStat
                    label={t("miniStats.activeDays")}
                    value={formatNumber(stats.activeDays)}
                    color="#34d399"
                  />
                  <MiniStat
                    label={t("miniStats.mergedPrs")}
                    value={formatNumber(stats.prsMerged)}
                    color="#c77dff"
                  />
                  <MiniStat
                    label={t("miniStats.peakHour")}
                    value={formatPeakHour(stats.peakCodingHour)}
                    color="#22d3ee"
                  />
                </div>

                {stats.partial && (
                  <p className="border-2 border-warning/40 bg-warning/10 p-3 text-sm text-amber-100">
                    {t("partialYear", { year: String(stats.year) })}
                  </p>
                )}
              </aside>
            </section>

            <nav
              aria-label={t("navAria")}
              className="flex flex-wrap justify-center gap-2 pb-6"
            >
              {slides.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSlide(index)}
                  aria-current={slide === index ? "step" : undefined}
                  aria-label={t("goToSlideAria", {
                    number: formatNumber(index + 1),
                    metric: item.metric,
                  })}
                  className={`h-3 w-8 transition ${
                    slide === index ? "" : "bg-white/20 hover:bg-white/40"
                  }`}
                  style={
                    slide === index
                      ? {
                          background: LEVEL_COLORS[index % LEVEL_COLORS.length],
                        }
                      : undefined
                  }
                />
              ))}
            </nav>
          </>
        ) : null}
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="relative border-2 border-white/15 bg-white/[0.04] p-4">
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1"
        style={{ background: color }}
      />
      <p className="font-pixel text-[10px] uppercase tracking-[0.18em] text-slate-400">
        {label}
      </p>
      <p className="mt-2 break-words font-pixel text-xl text-white">{value}</p>
    </div>
  );
}
