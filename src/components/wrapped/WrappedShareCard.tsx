"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { WrappedStats } from "@/lib/wrapped";
import { languageColor } from "@/lib/language-colors";
import PixelSprite from "@/components/buddy/PixelSprite";
import { ContributionGrid, type StoryHelpers } from "./WrappedStorySlides";

type Format = "story" | "post";

const SIZES: Record<
  Format,
  { width: number; height: number; preview: number; ratio: number }
> = {
  // 1080 x 1920 once rendered at 3x: Instagram / WhatsApp story size.
  story: { width: 360, height: 640, preview: 0.62, ratio: 3 },
  // 1200 x 630 at 2x: the link-card size X and LinkedIn use.
  post: { width: 600, height: 315, preview: 0.5, ratio: 2 },
};

const INK = "#05070f";

interface CardProps {
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  format: Format;
}

function Tile({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="relative min-w-0 border-2 border-white/15 bg-white/[0.05] px-2.5 pb-2 pt-3">
      <span
        className="absolute inset-x-0 top-0 h-1"
        style={{ background: color }}
      />
      <p className="truncate font-pixel text-[8px] uppercase tracking-[0.14em] text-white/60">
        {label}
      </p>
      <p className="mt-1 truncate font-pixel text-[17px] leading-tight text-white">
        {value}
      </p>
    </div>
  );
}

/** The card itself, drawn at its real size and exported with html-to-image. */
const ShareCard = forwardRef<HTMLDivElement, CardProps>(function ShareCard(
  { stats, helpers, avatarUrl, format },
  ref
) {
  const { t, formatNumber } = helpers;
  const c = (key: string, values?: Record<string, string | number>) =>
    t(`stories.card.${key}`, values);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const size = SIZES[format];
  const topLanguage = stats.topLanguages[0]?.name;
  const tiles = [
    {
      label: c("commits"),
      value: formatNumber(stats.totalCommits),
      color: "#f2c14e",
    },
    {
      label: c("streak"),
      value: c("daysUnit", { days: formatNumber(stats.longestStreak) }),
      color: "#fb923c",
    },
    {
      label: c("days"),
      value: formatNumber(stats.activeDays),
      color: "#34d399",
    },
    { label: c("prs"), value: formatNumber(stats.prsMerged), color: "#c77dff" },
    {
      label: c("topLanguage"),
      value: topLanguage ?? "—",
      color: topLanguage ? languageColor(topLanguage) : "#6ba8ff",
    },
    {
      label: c("peakHour"),
      value: helpers.formatPeakHour(stats.peakCodingHour),
      color: "#22d3ee",
    },
  ];

  const avatar =
    avatarUrl && !avatarFailed ? (
      // eslint-disable-next-line @next/next/no-img-element -- exported to PNG, must be a plain same-origin <img>
      <img
        src={avatarUrl}
        alt=""
        width={56}
        height={56}
        crossOrigin="anonymous"
        onError={() => setAvatarFailed(true)}
        className="h-14 w-14 border-2 border-white object-cover"
        style={{ imageRendering: "pixelated" }}
      />
    ) : (
      <span className="grid h-14 w-14 place-items-center border-2 border-white bg-[#6ba8ff]">
        <PixelSprite frame="idle" scale={3} />
      </span>
    );

  const persona = helpers.persona && (
    <div className="border-2 border-black bg-[#f472b6] px-3 py-2 text-[#05070f] shadow-[4px_4px_0_0_#000]">
      <p className="font-pixel text-[8px] uppercase tracking-[0.18em]">
        {t("stories.slides.persona.eyebrow")}
      </p>
      <p className="mt-1 font-pixel text-[18px] uppercase leading-tight">
        {stats.personality.icon} {helpers.persona.name}
      </p>
    </div>
  );

  // GitHub logins run to 39 characters; shrink instead of cutting them off.
  const handleLength = stats.username.length + 1;
  const handleSize = (base: number) =>
    handleLength <= 11 ? base : handleLength <= 17 ? base - 7 : base - 10;
  const languageMix = stats.topLanguages.slice(0, 4);

  const header = (
    <div className="flex items-center justify-between gap-2">
      <span className="font-pixel text-[11px] uppercase tracking-[0.16em] text-white">
        <span className="text-[#6ba8ff]">▲</span> DevTrack
      </span>
      <span className="bg-[#f2c14e] px-2 py-1 font-pixel text-[9px] uppercase tracking-[0.12em] text-[#05070f]">
        {c("title")} {stats.year}
      </span>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between">
      <span className="font-pixel text-[9px] uppercase tracking-[0.14em] text-white/70">
        {c("footer")}
      </span>
      <PixelSprite frame="jump" scale={2} />
    </div>
  );

  return (
    <div
      ref={ref}
      className="wrapped-dots relative flex flex-col overflow-hidden text-white"
      style={
        {
          width: size.width,
          height: size.height,
          background: INK,
          "--story-fg": "#ffffff",
          padding: format === "story" ? 20 : 18,
          gap: format === "story" ? 16 : 0,
        } as CSSProperties
      }
    >
      {format === "story" ? (
        <>
          {header}
          <div className="flex items-center gap-3">
            {avatar}
            <div className="min-w-0">
              <p
                className="break-all font-display font-extrabold leading-tight"
                style={{ fontSize: handleSize(22) }}
              >
                @{stats.username}
              </p>
              <p className="font-pixel text-[9px] uppercase tracking-[0.16em] text-white/60">
                {c("title")} · {stats.year}
              </p>
            </div>
          </div>
          {persona}
          <div className="grid grid-cols-2 gap-2">
            {tiles.map((tile) => (
              <Tile key={tile.label} {...tile} />
            ))}
          </div>
          {stats.dailyLevels && (
            <div className="border-2 border-white/15 p-2">
              <ContributionGrid
                levels={stats.dailyLevels}
                year={stats.year}
                color="#34d399"
                animate={false}
                cell={4}
              />
            </div>
          )}
          {languageMix.length > 0 && (
            <div>
              <div className="flex h-3 w-full border-2 border-white/15">
                {languageMix.map((language) => (
                  <span
                    key={language.name}
                    className="h-full"
                    style={{
                      width: `${language.percentage}%`,
                      background: languageColor(language.name),
                    }}
                  />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 font-pixel text-[8px] uppercase tracking-[0.1em] text-white/75">
                {languageMix.map((language) => (
                  <li key={language.name} className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2"
                      style={{ background: languageColor(language.name) }}
                    />
                    {language.name} {formatNumber(language.percentage)}%
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-auto">{footer}</div>
        </>
      ) : (
        <div className="flex h-full gap-4">
          <div className="flex w-[44%] flex-col gap-3">
            {header}
            <div className="flex items-center gap-3">
              {avatar}
              <p
                className="min-w-0 break-all font-display font-extrabold leading-tight"
                style={{ fontSize: handleSize(20) }}
              >
                @{stats.username}
              </p>
            </div>
            {persona}
            <div className="mt-auto">{footer}</div>
          </div>
          <div className="grid flex-1 grid-cols-2 content-center gap-2">
            {tiles.map((tile) => (
              <Tile key={tile.label} {...tile} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

async function renderCard(node: HTMLElement, format: Format) {
  const { toBlob } = await import("html-to-image");
  const blob = await toBlob(node, {
    pixelRatio: SIZES[format].ratio,
    cacheBust: true,
    backgroundColor: INK,
  });
  if (!blob) throw new Error("Card render returned nothing");
  return blob;
}

export default function WrappedShareCard({
  stats,
  helpers,
  avatarUrl,
  shareUrl,
  shareText,
}: {
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  shareUrl: string;
  shareText: string;
}) {
  const { t } = helpers;
  const sh = (key: string) => t(`stories.share.${key}`);
  const [format, setFormat] = useState<Format>("story");
  const [status, setStatus] = useState<"idle" | "busy" | "copied" | "failed">(
    "idle"
  );
  const cardRef = useRef<HTMLDivElement>(null);
  // Rendered ahead of time: phones only open the share sheet straight from a tap.
  const fileRef = useRef<{ format: Format; file: File } | null>(null);
  const size = SIZES[format];
  const fileName = `devtrack-year-in-code-${stats.year}-${format}.png`;

  const prepare = useCallback(async () => {
    if (fileRef.current?.format === format) return fileRef.current.file;
    if (!cardRef.current) throw new Error("Card not mounted");
    const blob = await renderCard(cardRef.current, format);
    const file = new File([blob], fileName, { type: "image/png" });
    fileRef.current = { format, file };
    return file;
  }, [fileName, format]);

  useEffect(() => {
    fileRef.current = null;
    const timer = setTimeout(() => {
      prepare().catch(() => undefined);
    }, 900);
    return () => clearTimeout(timer);
  }, [prepare]);

  const download = useCallback(async () => {
    setStatus("busy");
    try {
      const file = await prepare();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  }, [fileName, prepare]);

  const share = useCallback(async () => {
    const ready =
      fileRef.current?.format === format ? fileRef.current.file : null;
    if (ready && navigator.canShare?.({ files: [ready] })) {
      try {
        await navigator.share({
          files: [ready],
          text: `${shareText} ${shareUrl}`,
        });
      } catch (error) {
        if ((error as Error)?.name !== "AbortError") await download();
      }
      return;
    }
    if (!ready && typeof navigator.share === "function") {
      setStatus("busy");
      try {
        const file = await prepare();
        setStatus("idle");
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            text: `${shareText} ${shareUrl}`,
          });
          return;
        }
      } catch (error) {
        setStatus("idle");
        if ((error as Error)?.name === "AbortError") return;
      }
    }
    await download();
  }, [download, format, prepare, shareText, shareUrl]);

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatus("copied");
      setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("failed");
    }
  }, [shareUrl]);

  const twitterUrl = `https://twitter.com/intent/tweet?${new URLSearchParams({ text: shareText, url: shareUrl })}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url: shareUrl })}`;
  const button =
    "inline-flex min-h-11 items-center justify-center border-2 px-3 font-pixel text-[11px] uppercase tracking-[0.1em] transition";

  return (
    <div className="flex h-full flex-col items-center gap-4">
      <div
        role="radiogroup"
        aria-label={sh("formatAria")}
        className="flex border-2 border-white/25"
      >
        {(["story", "post"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={format === option}
            onClick={() => setFormat(option)}
            className={`min-h-9 px-4 font-pixel text-[10px] uppercase tracking-[0.14em] ${
              format === option
                ? "bg-white text-[#05070f]"
                : "text-white/70 hover:text-white"
            }`}
          >
            {sh(option)}
          </button>
        ))}
      </div>

      <div
        key={format}
        className="story-flip relative shrink-0 shadow-[8px_8px_0_0_#f2c14e]"
        style={{
          width: size.width * size.preview,
          height: size.height * size.preview,
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `scale(${size.preview})` }}
          role="img"
          aria-label={t("stories.card.imageAlt", {
            year: String(stats.year),
            username: stats.username,
          })}
        >
          <ShareCard
            ref={cardRef}
            stats={stats}
            helpers={helpers}
            avatarUrl={avatarUrl}
            format={format}
          />
        </div>
      </div>

      <div className="grid w-full max-w-sm grid-cols-2 gap-2">
        <button
          type="button"
          onClick={share}
          disabled={status === "busy"}
          className={`${button} col-span-2 border-[#f2c14e] bg-[#f2c14e] text-[#05070f] hover:brightness-110 disabled:opacity-60`}
        >
          {status === "busy" ? sh("preparing") : `↗ ${sh("share")}`}
        </button>
        <button
          type="button"
          onClick={download}
          disabled={status === "busy"}
          className={`${button} border-white bg-white text-[#05070f] hover:bg-white/90 disabled:opacity-60`}
        >
          ↓ {sh("download")}
        </button>
        <button
          type="button"
          onClick={copyLink}
          className={`${button} border-white/30 text-white hover:border-white`}
        >
          {status === "copied" ? sh("copied") : sh("copyLink")}
        </button>
        <a
          href={twitterUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${button} border-white/30 text-white hover:border-white`}
        >
          {sh("shareOnX")}
        </a>
        <a
          href={linkedInUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${button} border-white/30 text-white hover:border-white`}
        >
          {sh("linkedIn")}
        </a>
      </div>
      <p
        aria-live="polite"
        className="min-h-5 text-center text-sm text-rose-200"
      >
        {status === "failed" ? sh("failed") : ""}
      </p>
    </div>
  );
}
