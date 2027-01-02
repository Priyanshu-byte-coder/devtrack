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
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import { nativeSelectClass } from "@/components/ui/select";
import { shareUrl } from "@/lib/gamification/share-text";
import { cn } from "@/lib/utils";
import { Chiptune } from "@/components/wrapped/chiptune";
import { createScenes, type Words } from "@/components/wrapped/show/scenes";
import { blankYear } from "@/components/wrapped/show/blankYear";
import { setShow } from "@/components/wrapped/show/showState";
import {
  buildStories,
  personaColor,
  type Story,
  type StoryHelpers,
} from "@/components/wrapped/WrappedStorySlides";
import WrappedShareCard, {
  type ShareCaptions,
} from "@/components/wrapped/WrappedShareCard";
import "@/components/wrapped/wrapped.css";

const MUTE_KEY = "devtrack:wrapped-muted";
const HOLD_MS = 180;
/** Pixels the start button and the year take at the bottom of a phone. */
const START_ROW = 92;
const GOLD = "#ffbe2e";

const loadShow = early(() =>
  import("@/components/wrapped/show/stage").then((m) => m.createShow)
);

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

/**
 * The year the recap opens on. In January the new year is only days old, so
 * last year's recap is the one people come for; the new year stays listed.
 */
function defaultYear(years: number[]) {
  const now = new Date();
  return (now.getMonth() === 0 ? years[1] : years[0]) ?? now.getFullYear();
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

export default function WrappedExperience() {
  const t = useTranslations("wrapped");
  const locale = useLocale();
  const router = useRouter();
  const { data: session } = useSession();
  useBitOnStage();
  const years = useMemo(buildYearOptions, []);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    defaultYear(years)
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
  const pageUrl = `${shareOrigin}/wrapped?year=${selectedYear}`;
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
    };
    return {
      text: t("share.text", values),
      x: t("share.xText", values),
      linkedin: t("share.linkedinText", {
        ...values,
        url: shareUrl(pageUrl, "linkedin", "wrapped"),
      }),
      whatsapp: t("share.whatsappText", {
        ...values,
        url: shareUrl(pageUrl, "whatsapp", "wrapped"),
      }),
      instagram: t("share.instagramText", values),
    };
  }, [formatNumber, formatPeakHour, helpers, pageUrl, stats, t]);

  const avatarUrl = session?.user?.image
    ? `/_next/image?url=${encodeURIComponent(session.user.image)}&w=128&q=75`
    : null;

  const stories = useMemo<Story[]>(() => {
    if (!stats || !helpers) return [];
    return [
      ...buildStories(stats, helpers),
      {
        id: "final",
        color: personaColor(stats.personality?.id),
        durationMs: null,
        content: (
          <WrappedShareCard
            title={t("stories.slides.final.title", {
              year: String(stats.year),
            })}
            stats={stats}
            helpers={helpers}
            avatarUrl={avatarUrl}
            displayName={session?.user?.name}
            pageUrl={pageUrl}
            captions={shareCaptions}
            onReplay={() => {
              setIndex(0);
              setRun((value) => value + 1);
            }}
          />
        ),
      },
    ];
  }, [
    avatarUrl,
    helpers,
    session?.user?.name,
    shareCaptions,
    pageUrl,
    stats,
    t,
  ]);

  const story = stories[Math.min(index, Math.max(0, stories.length - 1))];
  const isLast = index >= stories.length - 1;
  const playing = phase === "playing" && stats && story;

  /* The 3D stage follows the story. */
  useEffect(() => {
    const words: Words = {
      month: (month) =>
        new Intl.DateTimeFormat(locale, {
          month: "short",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(2026, month, 1))),
      weekday: (day) =>
        new Intl.DateTimeFormat(locale, {
          weekday: "long",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(2023, 0, 1 + day))),
      hour: (hour) => formatPeakHour({ hour, label: "", commits: 0 }),
      number: formatNumber,
    };
    const shown =
      stats?.year === selectedYear ? stats : blankYear(selectedYear);
    setShow({ scenes: createScenes(shown, words) });
  }, [formatNumber, formatPeakHour, locale, selectedYear, stats]);
  const sceneId = playing ? story.id : "intro";
  useEffect(
    () => setShow({ id: sceneId, foot: playing ? 0 : START_ROW }),
    [playing, sceneId]
  );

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
        if (document.querySelector('.wr [aria-expanded="true"]')) return;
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

  return (
    <div
      // A film: dark by day too.
      className="wr night"
      data-scene={sceneId}
      data-paused={paused ? "true" : "false"}
      data-phase={!playing ? "start" : isLast ? "card" : "story"}
      style={{ "--c": playing ? story.color : GOLD } as CSSProperties}
    >
      <PropStage load={loadShow} />
      <h1 className="sr-only">{t("header.title")}</h1>

      {playing ? (
        <section aria-label={t("header.title")}>
          <div
            key={`${run}-${story.id}`}
            className="wr-story"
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
              className="wr-tap"
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onPointerLeave={onPointerCancel}
              onContextMenu={(event) => event.preventDefault()}
            />
          )}

          <div className="wr-bar">
            <div
              aria-label={t("stories.progressAria")}
              role="group"
              className="wr-progress"
            >
              {stories.map((item, position) => (
                <span
                  key={item.id}
                  data-done={
                    position < index ||
                    (position === index && item.durationMs === null) ||
                    undefined
                  }
                >
                  {position === index && item.durationMs !== null && (
                    <i
                      key={`${run}-${index}`}
                      className="wr-fill"
                      style={
                        { "--ms": `${item.durationMs}ms` } as CSSProperties
                      }
                      onAnimationEnd={() => go(index + 1)}
                    />
                  )}
                </span>
              ))}
            </div>
            <div className="wr-controls">
              <button
                type="button"
                onClick={() => go(index - 1)}
                disabled={index === 0}
                aria-label={t("stories.previous")}
                className="wr-key"
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                disabled={isLast}
                aria-label={t("stories.next")}
                className="wr-key"
              >
                <ChevronRight aria-hidden="true" />
              </button>
              {!isLast && (
                <button
                  type="button"
                  onClick={() => setPaused((value) => !value)}
                  aria-label={paused ? t("stories.resume") : t("stories.pause")}
                  aria-pressed={paused}
                  className="wr-key"
                >
                  {paused ? (
                    <Play aria-hidden="true" />
                  ) : (
                    <Pause aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={toggleMute}
                aria-label={
                  muted ? t("stories.soundOff") : t("stories.soundOn")
                }
                aria-pressed={!muted}
                className="wr-key"
              >
                {muted ? (
                  <VolumeX aria-hidden="true" />
                ) : (
                  <Volume2 aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={close}
                aria-label={t("stories.close")}
                className="wr-key"
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section aria-label={t("header.title")}>
          <div className="wr-bar">
            <button
              type="button"
              onClick={close}
              aria-label={t("stories.close")}
              className="wr-key"
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="wr-copy wr-start">
            {hasError ? (
              <>
                <h2 className="wr-title">{t("error.title")}</h2>
                <p className="wr-caption">{t("error.message")}</p>
              </>
            ) : (
              <h2 className="wr-title">
                {t("stories.startTitle", { year: String(selectedYear) })}
              </h2>
            )}
            {!loading && !hasError && (
              <p className="wr-caption">
                {t("stories.startBody")}
                {stats?.partial && stats.year === years[0] && (
                  <span>{t("partialYear", { year: String(stats.year) })}</span>
                )}
              </p>
            )}
            <div className="nd-row">
              {loading ? (
                <p role="status" className="wr-loading">
                  {t("loading")}
                </p>
              ) : hasError ? (
                <button
                  type="button"
                  onClick={() => setReloadKey((value) => value + 1)}
                  className="nd-btn wr-go"
                >
                  {t("error.retry")}
                </button>
              ) : (
                <button type="button" onClick={start} className="nd-btn wr-go">
                  {t("stories.start")}
                </button>
              )}
              <label className="wr-year nd-line">
                <span className="sr-only">{t("stories.yearLabel")}</span>
                <select
                  value={selectedYear}
                  onChange={(event) =>
                    setSelectedYear(Number(event.target.value))
                  }
                  className={cn(nativeSelectClass, "wr-select")}
                >
                  {years.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
