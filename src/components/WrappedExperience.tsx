"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import type { WrappedPersonality, WrappedStats } from "@/lib/wrapped";
import PixelSprite from "@/components/buddy/PixelSprite";
import PixelLoader from "@/components/buddy/PixelLoader";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Chiptune } from "@/components/wrapped/chiptune";
import {
  buildStories,
  type Story,
  type StoryHelpers,
} from "@/components/wrapped/WrappedStorySlides";
import WrappedShareCard, {
  type ShareCaptions,
} from "@/components/wrapped/WrappedShareCard";

const MUTE_KEY = "devtrack:wrapped-muted";
const HOLD_MS = 180;
const INK = "#05070f";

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

function readMuted() {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

/** English month names, as the API sends the best month. */
const MONTH_NAMES = [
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

/** Stagger for the `.story-in` entrance (read by the CSS as --d). */
const delayStyle = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default function WrappedExperience() {
  const t = useTranslations("wrapped");
  const locale = useLocale();
  const router = useRouter();
  const { data: session } = useSession();
  const years = useMemo(buildYearOptions, []);
  const [selectedYear, setSelectedYear] = useState<number>(
    years[0] ?? new Date().getFullYear()
  );
  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [origin, setOrigin] = useState("");
  const [phase, setPhase] = useState<"intro" | "playing">("intro");
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const music = useRef<Chiptune | null>(null);
  const hold = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    held: boolean;
  }>({
    timer: null,
    held: false,
  });

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale),
    [locale]
  );
  const formatNumber = useCallback(
    (value: number) => numberFormatter.format(value),
    [numberFormatter]
  );

  const formatPeakHour = useCallback(
    (peak: WrappedStats["peakCodingHour"]) => {
      if (peak.hour === null) return t("noPeakHour");
      const date = new Date(Date.UTC(2026, 0, 1, peak.hour, 0, 0));
      const short = new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        timeZone: "UTC",
      }).format(date);
      // 24-hour locales print a bare "22"; add ":00" so it reads as a time.
      return /^\d{1,2}$/.test(short.trim())
        ? new Intl.DateTimeFormat(locale, {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "UTC",
          }).format(date)
        : short;
    },
    [locale, t]
  );

  const resolvePersona = useCallback(
    (personality: WrappedPersonality, current: WrappedStats) => {
      if (!KNOWN_PERSONAS.has(personality.id)) {
        return {
          name: personality.name,
          description: personality.description,
          reason: personality.reason,
        };
      }
      const id = personality.id;
      const name = t(`personas.${id}.name`);
      const description = t(`personas.${id}.description`);
      let reason = personality.reason;
      const number = personality.reason.match(/(\d+)/)?.[1];
      if (id === "weekend_warrior" && number) {
        reason = t("personas.weekend_warrior.reason", {
          percent: formatNumber(Number(number)),
        });
      } else if (id === "night_architect") {
        reason = t("personas.night_architect.reason");
      } else if (id === "sprint_builder" && number) {
        reason = t("personas.sprint_builder.reason", {
          commits: formatNumber(Number(number)),
        });
      } else if (id === "silent_architect") {
        reason = t("personas.silent_architect.reason");
      } else if (id === "consistency_monk") {
        reason =
          current.longestStreak > 21
            ? t("personas.consistency_monk.reasonStreak", {
                days: formatNumber(current.longestStreak),
              })
            : current.activeDays > 100
              ? t("personas.consistency_monk.reasonDays", {
                  days: formatNumber(current.activeDays),
                })
              : t("personas.consistency_monk.reasonSteady");
      }
      return { name, description, reason };
    },
    [formatNumber, t]
  );

  const helpers = useMemo<StoryHelpers | null>(() => {
    if (!stats) return null;
    return {
      t: (key, values) => t(key, values),
      formatNumber,
      formatMonth: (month, style = "long") =>
        new Intl.DateTimeFormat(locale, {
          month: style,
          timeZone: "UTC",
        }).format(new Date(Date.UTC(stats.year, month, 1))),
      // 1 January 2023 was a Sunday.
      formatWeekday: (day) =>
        new Intl.DateTimeFormat(locale, {
          weekday: "long",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(2023, 0, 1 + day))),
      formatPeakHour,
      formatRepoName: (name) =>
        name === "No public repository"
          ? t("noPublicRepo")
          : name === "No repository data"
            ? t("noRepoData")
            : name,
      persona: stats.personality
        ? resolvePersona(stats.personality, stats)
        : null,
    };
  }, [formatNumber, formatPeakHour, locale, resolvePersona, stats, t]);

  useEffect(() => {
    const requested = Number(
      new URLSearchParams(window.location.search).get("year")
    );
    if (!Number.isNaN(requested) && years.includes(requested))
      setSelectedYear(requested);
    setOrigin(window.location.origin);
    setMuted(readMuted());
  }, [years]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setHasError(false);
    setIndex(0);
    fetch(`/api/wrapped?year=${selectedYear}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load wrapped data");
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
        if (err.name !== "AbortError") setHasError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedYear, reloadKey]);

  // A link from a local or preview copy of DevTrack is useless to the people
  // it's sent to, so those share the public site instead.
  const shareOrigin =
    /^https?:\/\/(localhost|127\.|\[::1\]|[^/]*\.local(:|$))/.test(origin)
      ? "https://devtrack.live"
      : origin;
  const shareUrl = `${shareOrigin}/wrapped?year=${selectedYear}`;
  const shareCaptions = useMemo<ShareCaptions>(() => {
    if (!stats || !helpers) {
      const fallback = t("share.fallbackText");
      return {
        text: fallback,
        x: fallback,
        linkedin: fallback,
        whatsapp: fallback,
        instagram: fallback,
      };
    }
    const persona = helpers.persona
      ? t("share.personaPrefix", {
          icon: stats.personality.icon,
          name: helpers.persona.name,
        })
      : "";
    const values = {
      year: String(stats.year),
      persona,
      // Own line in the X post, so it doesn't run into the stats.
      personaLine: helpers.persona
        ? `${stats.personality.icon} ${helpers.persona.name}\n`
        : "",
      commits: formatNumber(stats.totalCommits),
      streak: formatNumber(stats.longestStreak),
      prs: formatNumber(stats.prsMerged),
      days: formatNumber(stats.activeDays),
      language: stats.topLanguages[0]?.name ?? t("share.defaultLanguage"),
      hour: formatPeakHour(stats.peakCodingHour),
      month: helpers.formatMonth(
        Math.max(0, MONTH_NAMES.indexOf(stats.mostProductiveMonth?.name ?? ""))
      ),
      url: shareUrl,
    };
    return {
      text: t("share.text", values),
      x: t("share.xText", values),
      linkedin: t("share.linkedinText", values),
      whatsapp: t("share.whatsappText", values),
      instagram: t("share.instagramText", values),
    };
  }, [formatNumber, formatPeakHour, helpers, shareUrl, stats, t]);

  const avatarUrl = session?.user?.image
    ? `/_next/image?url=${encodeURIComponent(session.user.image)}&w=128&q=75`
    : null;

  const stories = useMemo<Story[]>(() => {
    if (!stats || !helpers) return [];
    return [
      ...buildStories(stats, helpers),
      {
        id: "final",
        bg: INK,
        fg: "#ffffff",
        durationMs: null,
        content: (
          // Fits the frame without scrolling: the card preview shrinks to
          // whatever room the header and buttons leave.
          <div className="flex h-full flex-col items-center overflow-hidden px-4 pb-4 pt-[68px] [@media(max-height:720px)]:pb-3 [@media(max-height:720px)]:pt-[58px]">
            <div className="flex shrink-0 flex-col items-center">
              <p className="story-in flex items-center gap-2 border-2 border-[#f2c14e] bg-[#f2c14e]/10 px-3 py-1 [@media(max-height:720px)]:hidden font-pixel text-[9px] uppercase tracking-[0.22em] text-[#f2c14e]">
                <span className="story-blink" aria-hidden="true">
                  ★
                </span>
                {t("stories.slides.final.eyebrow")}
                <span className="story-blink" aria-hidden="true">
                  ★
                </span>
              </p>
              <h2
                className="story-in mb-3 mt-2 text-center font-display text-[24px] font-extrabold leading-tight [@media(max-height:720px)]:mt-0 [@media(max-height:720px)]:text-[19px]"
                style={delayStyle(120)}
              >
                {t("stories.slides.final.title", { year: String(stats.year) })}
              </h2>
            </div>
            <WrappedShareCard
              stats={stats}
              helpers={helpers}
              avatarUrl={avatarUrl}
              displayName={session?.user?.name}
              shareUrl={shareUrl}
              captions={shareCaptions}
              onReplay={() => {
                setIndex(0);
                setRun((value) => value + 1);
              }}
            />
          </div>
        ),
      },
    ];
  }, [
    avatarUrl,
    helpers,
    session?.user?.name,
    shareCaptions,
    shareUrl,
    stats,
    t,
  ]);

  const story = stories[Math.min(index, Math.max(0, stories.length - 1))];
  const isLast = index >= stories.length - 1;

  const go = useCallback(
    (next: number) => {
      setIndex((current) => {
        const clamped = Math.max(0, Math.min(stories.length - 1, next));
        if (clamped !== current) music.current?.blip();
        return clamped;
      });
      setPaused(false);
    },
    [stories.length]
  );

  const start = useCallback(() => {
    setIndex(0);
    setRun((value) => value + 1);
    setPaused(false);
    setPhase("playing");
    if (!muted) {
      music.current ??= new Chiptune();
      void music.current.start();
    }
  }, [muted]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {
      // Private mode: the choice just isn't remembered.
    }
    if (next) {
      music.current?.setMuted(true);
    } else {
      music.current ??= new Chiptune();
      music.current.setMuted(false);
      void music.current.start();
    }
  }, [muted]);

  const close = useCallback(() => {
    music.current?.stop();
    if (window.history.length > 1) router.back();
    else router.push("/dashboard");
  }, [router]);

  // Stop the music when the tab is hidden or the page unmounts.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) music.current?.stop();
      else if (phase === "playing" && !muted) void music.current?.start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [muted, phase]);

  useEffect(() => () => music.current?.dispose(), []);

  // The stories own the whole screen while open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("select, input, textarea")) return;
      if (event.key === "ArrowRight") go(index + 1);
      else if (event.key === "ArrowLeft") go(index - 1);
      else if (event.key === "Escape") {
        // An open tooltip closes first.
        if (document.querySelector('.wrapped-frame [aria-expanded="true"]'))
          return;
        close();
      } else if (event.key === "m" || event.key === "M") toggleMute();
      else if (event.key === " " && !target?.closest("button, a")) {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, go, index, phase, toggleMute]);

  const onPointerDown = () => {
    hold.current.held = false;
    hold.current.timer = setTimeout(() => {
      hold.current.held = true;
      setPaused(true);
    }, HOLD_MS);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (hold.current.timer) clearTimeout(hold.current.timer);
    if (hold.current.held) {
      hold.current.held = false;
      setPaused(false);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    go(x < rect.width * 0.3 ? index - 1 : index + 1);
  };

  const onPointerCancel = () => {
    if (hold.current.timer) clearTimeout(hold.current.timer);
    if (hold.current.held) setPaused(false);
    hold.current.held = false;
  };

  const playing = phase === "playing" && stats && story;
  const colours = {
    "--story-bg": playing ? story.bg : INK,
    "--story-fg": playing ? story.fg : "#ffffff",
  } as CSSProperties;
  const iconButton =
    "grid h-9 min-w-9 place-items-center border-2 border-current px-2 font-pixel text-[11px] uppercase hover:opacity-80";
  const arrowButton =
    "hidden h-12 w-12 shrink-0 place-items-center border-2 border-white/40 font-pixel text-white transition hover:border-white disabled:opacity-30 md:grid";

  return (
    <div
      className="wrapped-stage fixed inset-0 z-[80] flex items-center justify-center gap-6"
      style={colours}
    >
      <div
        aria-hidden="true"
        className="wrapped-backdrop pointer-events-none absolute inset-0 hidden md:block"
      />
      <h1 className="sr-only">{t("header.title")}</h1>

      {playing && (
        <button
          type="button"
          onClick={() => go(index - 1)}
          disabled={index === 0}
          aria-label={t("stories.previous")}
          className={arrowButton}
        >
          ◀
        </button>
      )}

      <section
        aria-label={t("header.title")}
        data-paused={paused ? "true" : "false"}
        className="wrapped-frame relative h-[100dvh] w-full overflow-hidden md:aspect-[9/16] md:h-[min(92dvh,880px)] md:w-auto"
      >
        <div
          aria-hidden="true"
          className="wrapped-dots pointer-events-none absolute inset-0 opacity-50"
        />

        {playing ? (
          <>
            <div
              aria-label={t("stories.progressAria")}
              role="group"
              className="absolute inset-x-0 top-0 z-30 flex gap-1 px-3"
              style={{ paddingTop: "max(10px, env(safe-area-inset-top))" }}
            >
              {stories.map((item, position) => (
                <span
                  key={item.id}
                  className="h-1 flex-1 overflow-hidden"
                  style={{
                    background:
                      "color-mix(in srgb, currentColor 25%, transparent)",
                  }}
                >
                  {position < index ||
                  (position === index && item.durationMs === null) ? (
                    <span className="block h-full w-full bg-current" />
                  ) : position === index ? (
                    <span
                      key={`${run}-${index}`}
                      className="story-fill block h-full w-full bg-current"
                      style={
                        {
                          "--story-ms": `${item.durationMs}ms`,
                        } as CSSProperties
                      }
                      onAnimationEnd={() => go(index + 1)}
                    />
                  ) : null}
                </span>
              ))}
            </div>

            <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-[max(22px,calc(env(safe-area-inset-top)+14px))]">
              <p className="font-pixel text-[10px] uppercase tracking-[0.18em]">
                ▲ {t("header.title")} {stats.year}
              </p>
              <div className="flex gap-1.5">
                {isLast && (
                  <button
                    type="button"
                    onClick={() => go(index - 1)}
                    aria-label={t("stories.previous")}
                    className={iconButton}
                  >
                    ◀
                  </button>
                )}
                {!isLast && (
                  <button
                    type="button"
                    onClick={() => setPaused((value) => !value)}
                    aria-label={
                      paused ? t("stories.resume") : t("stories.pause")
                    }
                    aria-pressed={paused}
                    className={iconButton}
                  >
                    {paused ? "▶" : "II"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={
                    muted ? t("stories.soundOff") : t("stories.soundOn")
                  }
                  aria-pressed={!muted}
                  className={iconButton}
                >
                  {muted ? "♪×" : "♪"}
                </button>
                <button
                  type="button"
                  onClick={close}
                  aria-label={t("stories.close")}
                  className={iconButton}
                >
                  ✕
                </button>
              </div>
            </div>

            <div
              key={`${run}-${story.id}`}
              className="story-enter absolute inset-0"
              // A control inside a story (the languages (i)) holds the story.
              onFocusCapture={isLast ? undefined : () => setPaused(true)}
              onBlurCapture={isLast ? undefined : () => setPaused(false)}
            >
              <p className="sr-only" aria-live="polite">
                {t("stories.storyAria", {
                  current: index + 1,
                  total: stories.length,
                })}
              </p>
              {story.content}
            </div>

            {!isLast && (
              <div
                aria-hidden="true"
                title={t("stories.tapHint")}
                className="absolute inset-x-0 bottom-0 top-16 z-20 cursor-pointer select-none"
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onPointerLeave={onPointerCancel}
                onContextMenu={(event) => event.preventDefault()}
              />
            )}
          </>
        ) : (
          <div className="relative flex h-full flex-col overflow-y-auto scrollbar-thin px-6 pb-10 pt-16 text-white [@media(max-height:720px)]:px-3 [@media(max-height:720px)]:pb-2 [@media(max-height:720px)]:pt-2">
            <div className="flex items-center justify-between">
              <p className="font-pixel text-[10px] uppercase tracking-[0.2em] text-[#f2c14e]">
                <span className="text-[#6ba8ff]">▲</span> {t("header.eyebrow")}
              </p>
              <button
                type="button"
                onClick={close}
                aria-label={t("stories.close")}
                className={cn(iconButton, "text-white")}
              >
                ✕
              </button>
            </div>

            {loading ? (
              <div className="grid flex-1 place-items-center">
                <PixelLoader label={t("loading")} />
              </div>
            ) : hasError ? (
              <div className="grid flex-1 place-items-center">
                <div className="w-full border-2 border-destructive/60 bg-destructive/10 p-6 text-center">
                  <p className="font-pixel text-[10px] uppercase tracking-[0.2em] text-rose-300">
                    {t("error.eyebrow")}
                  </p>
                  <h2 className="mt-2 font-pixel text-xl uppercase">
                    {t("error.title")}
                  </h2>
                  <p className="mt-3 text-sm text-rose-100">
                    {t("error.message")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setReloadKey((value) => value + 1)}
                    className="mt-5 border-2 border-destructive bg-destructive px-4 py-2 font-pixel text-xs uppercase tracking-[0.12em] text-destructive-foreground hover:bg-destructive/90"
                  >
                    {t("error.retry")}
                  </button>
                </div>
              </div>
            ) : stats ? (
              <div className="flex flex-1 flex-col">
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <span className="story-bob">
                    <PixelSprite frame="idle" scale={8} />
                  </span>
                  <p className="mt-6 font-pixel text-[11px] uppercase tracking-[0.22em] text-[#34d399] [@media(max-height:720px)]:mt-2">
                    {t("stories.startEyebrow")}
                  </p>
                  <h2 className="mt-3 font-display text-[34px] font-extrabold leading-[1.05] [@media(max-height:720px)]:mt-2">
                    {t("stories.startTitle", { year: String(stats.year) })}
                  </h2>
                  <p className="mt-3 max-w-xs text-base text-white/75 [@media(max-height:720px)]:mt-2">
                    {t("stories.startBody")}
                  </p>
                  {stats.partial && stats.year === years[0] && (
                    <p className="mt-3 max-w-xs text-xs text-amber-200/90">
                      {t("partialYear", { year: String(stats.year) })}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-center gap-4 [@media(max-height:720px)]:gap-2">
                  <label className="flex items-center gap-3 font-pixel text-[10px] uppercase tracking-[0.16em] text-white/60">
                    {t("stories.yearLabel")}
                    <select
                      value={selectedYear}
                      onChange={(event) =>
                        setSelectedYear(Number(event.target.value))
                      }
                      className={cn(
                        nativeSelectClass,
                        "h-9 border-2 px-3 font-pixel text-sm"
                      )}
                    >
                      {years.map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={start}
                    className="w-full max-w-xs border-4 border-black bg-[#f2c14e] px-6 py-4 font-pixel text-base uppercase tracking-[0.14em] text-[#05070f] shadow-[6px_6px_0_0_#6ba8ff] transition hover:brightness-110"
                  >
                    {t("stories.start")}
                    <span aria-hidden="true" className="story-blink ml-1">
                      _
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {playing && (
        <button
          type="button"
          onClick={() => go(index + 1)}
          disabled={isLast}
          aria-label={t("stories.next")}
          className={arrowButton}
        >
          ▶
        </button>
      )}
    </div>
  );
}
