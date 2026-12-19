"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Check,
  Download,
  Link2,
  RotateCcw,
  Share2,
  Smartphone,
  Square,
} from "lucide-react";
import type { WrappedStats } from "@/lib/wrapped";
import { languageColor } from "@/lib/language-colors";
import PixelSprite from "@/components/buddy/PixelSprite";
import { ContributionGrid, type StoryHelpers } from "./WrappedStorySlides";
import { fitXText } from "./x-text";
import {
  InstagramIcon,
  LinkedInIcon,
  WhatsAppIcon,
  XIcon,
} from "./SocialIcons";

type Format = "story" | "post";
type Platform = "instagram" | "whatsapp" | "x" | "linkedin";

/** Drawn at this size, exported at `ratio` times it. */
const SIZES: Record<Format, { width: number; height: number; ratio: number }> =
  {
    // 1080 x 1920: Instagram and WhatsApp stories.
    story: { width: 360, height: 640, ratio: 3 },
    // 1080 x 1080: a feed post that Instagram, LinkedIn, X and WhatsApp all
    // show uncropped.
    post: { width: 360, height: 360, ratio: 3 },
  };

const INK = "#05070f";
const GOLD = "#f2c14e";
const PINK = "#f472b6";

const MONTHS = [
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

/**
 * Each class gets its own colour, so two people's cards look different at a
 * glance: the glow, frame, class badge and contribution grid follow it.
 */
const THEMES: Record<string, { accent: string; rgb: string }> = {
  weekend_warrior: { accent: "#fb923c", rgb: "251,146,60" },
  night_architect: { accent: "#a78bfa", rgb: "167,139,250" },
  sprint_builder: { accent: "#facc15", rgb: "250,204,21" },
  silent_architect: { accent: "#22d3ee", rgb: "34,211,238" },
  consistency_monk: { accent: "#34d399", rgb: "52,211,153" },
};
const DEFAULT_THEME = { accent: PINK, rgb: "244,114,182" };

interface CardProps {
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  /** GitHub display name, shown above the @handle when it differs. */
  displayName?: string | null;
  format: Format;
}

function Tile({
  label,
  value,
  color,
  compact,
}: {
  label: string;
  value: string;
  color: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`relative min-w-0 border-2 border-white/15 bg-white/[0.05] ${
        compact ? "px-2 pb-1.5 pt-2.5" : "px-2.5 pb-1.5 pt-2.5"
      }`}
    >
      <span
        className="absolute inset-x-0 top-0 h-1"
        style={{ background: color }}
      />
      <p
        className={`truncate font-pixel uppercase tracking-[0.12em] text-white/60 ${
          compact ? "text-[7px]" : "text-[8px]"
        }`}
      >
        {label}
      </p>
      <p
        className="mt-1 truncate font-pixel leading-tight text-white"
        // Long values (TypeScript, a repo name) step down instead of cutting off.
        style={{
          fontSize: compact
            ? value.length > 9
              ? 10
              : value.length > 7
                ? 12
                : 14
            : value.length > 13
              ? 13
              : 16,
        }}
      >
        {value}
      </p>
    </div>
  );
}

/** The card itself, drawn at its real size and exported with html-to-image. */
const ShareCard = forwardRef<HTMLDivElement, CardProps>(function ShareCard(
  { stats, helpers, avatarUrl, displayName, format },
  ref
) {
  const { t, formatNumber } = helpers;
  const c = (key: string, values?: Record<string, string | number>) =>
    t(`stories.card.${key}`, values);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const size = SIZES[format];
  const story = format === "story";
  const theme = THEMES[stats.personality?.id ?? ""] ?? DEFAULT_THEME;
  const name =
    displayName?.trim() &&
    displayName.trim().toLowerCase() !== stats.username.toLowerCase()
      ? displayName.trim()
      : null;
  const topLanguage = stats.topLanguages[0]?.name;
  const monthIndex = MONTHS.indexOf(stats.mostProductiveMonth?.name ?? "");
  const rawRepo = stats.mostContributedRepo?.name ?? "";
  const repoName = helpers.formatRepoName(rawRepo);
  const repoShort = repoName.includes("/")
    ? (repoName.split("/").pop() ?? repoName)
    : repoName;

  const tiles = [
    {
      label: c("commits"),
      value: formatNumber(stats.totalCommits),
      color: GOLD,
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
  const highlights = [
    ...(monthIndex >= 0 && stats.mostProductiveMonth.commits > 0
      ? [
          {
            label: c("bestMonth"),
            value: helpers.formatMonth(monthIndex),
            color: PINK,
          },
        ]
      : []),
    ...(repoShort && !rawRepo.startsWith("No ")
      ? [{ label: c("topRepo"), value: repoShort, color: "#6ba8ff" }]
      : []),
  ];

  const avatarSize = story ? 54 : 46;
  const avatar =
    avatarUrl && !avatarFailed ? (
      // eslint-disable-next-line @next/next/no-img-element -- exported to PNG, must be a plain same-origin <img>
      <img
        src={avatarUrl}
        alt=""
        width={avatarSize}
        height={avatarSize}
        crossOrigin="anonymous"
        onError={() => setAvatarFailed(true)}
        className="shrink-0 border-2 border-white object-cover shadow-[3px_3px_0_0_#000]"
        style={{ width: avatarSize, height: avatarSize }}
      />
    ) : (
      <span
        className="grid shrink-0 place-items-center border-2 border-white bg-[#6ba8ff] shadow-[3px_3px_0_0_#000]"
        style={{ width: avatarSize, height: avatarSize }}
      >
        <PixelSprite frame="idle" scale={story ? 3 : 2} />
      </span>
    );

  // GitHub logins run to 39 characters; shrink instead of cutting them off.
  const handleLength = stats.username.length + 1;
  const handleSize = (base: number) =>
    handleLength <= 11 ? base : handleLength <= 17 ? base - 6 : base - 9;
  const languageMix = stats.topLanguages.slice(0, 4);
  // 53 week columns fill the box: cell plus a 1px gap each.
  const gridWidth = size.width - (story ? 44 : 36) - 20;
  const cell = Math.max(3, Math.floor((gridWidth / 53 - 1) * 10) / 10);

  const header = (
    <div className="flex items-center justify-between gap-2">
      <span className="font-pixel text-[11px] uppercase tracking-[0.16em] text-white">
        <span className="text-[#6ba8ff]">▲</span> DevTrack
      </span>
      <span className="bg-[#f2c14e] px-2 py-1 font-pixel text-[9px] uppercase tracking-[0.12em] text-[#05070f] shadow-[2px_2px_0_0_#000]">
        {c("title")} {stats.year}
      </span>
    </div>
  );

  const persona = helpers.persona && (
    <div
      className={`border-2 border-black text-[#05070f] shadow-[4px_4px_0_0_#000] ${
        story ? "px-3 py-2" : "px-2 py-1"
      }`}
      style={{ background: theme.accent }}
    >
      {story && (
        <p className="font-pixel text-[8px] uppercase tracking-[0.18em]">
          {t("stories.slides.persona.eyebrow")}
        </p>
      )}
      <p
        className={`font-pixel uppercase leading-tight ${
          story ? "mt-1 text-[17px]" : "text-[10px]"
        }`}
      >
        {stats.personality.icon} {helpers.persona.name}
      </p>
      {story && helpers.persona.description && (
        <p className="mt-1 text-[10px] font-semibold leading-tight text-[#05070f]/80">
          {helpers.persona.description}
        </p>
      )}
    </div>
  );

  const grid = stats.dailyLevels && (
    <div className="flex justify-center border-2 border-white/15 bg-black/30 p-2">
      <ContributionGrid
        levels={stats.dailyLevels}
        year={stats.year}
        color={theme.accent}
        animate={false}
        cell={cell}
      />
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <PixelSprite frame="jump" scale={2} />
        <span className="font-pixel text-[9px] uppercase tracking-[0.14em] text-white/75">
          {c("footer")}
        </span>
      </div>
      <span className="border-2 border-black bg-white px-2 py-1 font-pixel text-[8px] uppercase tracking-[0.12em] text-[#05070f] shadow-[2px_2px_0_0_#000]">
        {c("cta")}
      </span>
    </div>
  );

  return (
    <div
      ref={ref}
      className="relative overflow-hidden text-white"
      style={{
        width: size.width,
        height: size.height,
        background: INK,
      }}
    >
      {/* Glow, dots and a frame, behind everything. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(120% 55% at 100% 0%, rgba(${theme.rgb},0.26), transparent 60%), radial-gradient(90% 45% at 0% 100%, rgba(107,168,255,0.16), transparent 60%)`,
        }}
      />
      {/* The class icon, huge and faint, behind the header. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute select-none leading-none opacity-[0.12]"
        style={{
          right: story ? -26 : -18,
          top: story ? 36 : 20,
          fontSize: story ? 170 : 120,
          transform: "rotate(-12deg)",
        }}
      >
        {stats.personality?.icon}
      </span>
      <span
        aria-hidden="true"
        className="wrapped-dots pointer-events-none absolute inset-0 opacity-60"
        style={{ "--story-fg": "#ffffff" } as CSSProperties}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[6px] border"
        style={{ borderColor: `rgba(${theme.rgb},0.35)` }}
      />

      <div
        className="relative flex h-full flex-col"
        style={{ padding: story ? 20 : 18, gap: story ? 8 : 9 }}
      >
        {header}
        <div className="flex items-center gap-3">
          {avatar}
          <div className="min-w-0 flex-1">
            {name ? (
              <>
                <p
                  className="line-clamp-2 font-display font-extrabold leading-tight"
                  style={{
                    fontSize:
                      name.length <= 14 ? (story ? 22 : 18) : story ? 18 : 15,
                  }}
                >
                  {name}
                </p>
                <p
                  className="mt-0.5 truncate font-pixel text-[10px] tracking-[0.06em]"
                  style={{ color: theme.accent }}
                >
                  @{stats.username}
                </p>
              </>
            ) : (
              <p
                className="break-all font-display font-extrabold leading-tight"
                style={{ fontSize: handleSize(story ? 24 : 19) }}
              >
                @{stats.username}
              </p>
            )}
            {story ? (
              !name && (
                <p className="mt-0.5 font-pixel text-[9px] uppercase tracking-[0.16em] text-white/60">
                  {c("title")} · {stats.year}
                </p>
              )
            ) : (
              <div className="mt-1 flex">{persona}</div>
            )}
          </div>
        </div>
        {story && persona}
        <div className={`grid gap-2 ${story ? "grid-cols-2" : "grid-cols-3"}`}>
          {tiles.map((tile) => (
            <Tile key={tile.label} {...tile} compact={!story} />
          ))}
          {story &&
            highlights.map((tile) => <Tile key={tile.label} {...tile} />)}
        </div>
        {grid}
        {story && languageMix.length > 0 && (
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
      </div>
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

/** Caption per place the recap can go; each holds the link where it needs it. */
export interface ShareCaptions {
  /** Short line for the phone share sheet ("More"), sent with the link. */
  text: string;
  /** Fitted to X's 280 characters before posting. */
  x: string;
  linkedin: string;
  whatsapp: string;
  instagram: string;
}

type Notice =
  | { key: "copied" }
  | { key: "failed" }
  | { key: "pick"; platform: Platform }
  | { key: "upload"; platform: Platform; file: string }
  | { key: "imageSaved" };

/**
 * Phones and tablets: their share sheet lists the installed apps, and
 * Instagram and WhatsApp there ask Story or Post, Status or chat. A desktop
 * share sheet has none of these apps, so desktops get the web composers.
 */
function isPhone() {
  if (typeof navigator === "undefined") return false;
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac.
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function copyText(text: string) {
  // Started inside the tap, so the browser still counts it as user-initiated.
  return (
    navigator.clipboard?.writeText(text).then(
      () => true,
      () => false
    ) ?? Promise.resolve(false)
  );
}

/** Puts the card on the clipboard, so it pastes into a post with ⌘V. */
function copyImage(file: File) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    return Promise.resolve(false);
  }
  return navigator.clipboard
    .write([new ClipboardItem({ [file.type]: file })])
    .then(
      () => true,
      () => false
    );
}

const PLATFORMS: Array<{
  id: Platform;
  label: string;
  color: string;
  icon: ReactNode;
}> = [
  {
    id: "instagram",
    label: "Instagram",
    color: "#d6249f",
    icon: <InstagramIcon size={26} />,
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    color: "#25d366",
    icon: <WhatsAppIcon size={26} className="text-[#25d366]" />,
  },
  {
    id: "x",
    label: "X",
    color: "#ffffff",
    icon: <XIcon size={22} className="text-white" />,
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    color: "#0a66c2",
    icon: <LinkedInIcon size={24} className="text-[#0a66c2]" />,
  },
];

export default function WrappedShareCard({
  stats,
  helpers,
  avatarUrl,
  shareUrl,
  captions,
  onReplay,
  displayName,
}: {
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  displayName?: string | null;
  shareUrl: string;
  captions: ShareCaptions;
  onReplay?: () => void;
}) {
  const { t } = helpers;
  const sh = (key: string, values?: Record<string, string | number>) =>
    t(`stories.share.${key}`, values);
  const [format, setFormat] = useState<Format>("story");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Both sizes stay mounted off-screen, so either can be exported any time.
  const storyRef = useRef<HTMLDivElement>(null);
  const postRef = useRef<HTMLDivElement>(null);
  // Rendered ahead of time: phones only open the share sheet straight from a tap.
  const files = useRef(new Map<Format, File>());
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const size = SIZES[format];

  // The preview takes whatever room the slide has left, so nothing scrolls.
  useLayoutEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () =>
      setBox({ width: node.clientWidth, height: node.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // Leaves room for the gold offset shadow. Before the first measure (or
  // where layout isn't measured), fall back to a small preview.
  const scale =
    box.width > 0 && box.height > 0
      ? Math.max(
          0,
          Math.min(
            (box.width - 12) / size.width,
            (box.height - 12) / size.height,
            1.3
          )
        )
      : 0.5;

  const prepare = useCallback(
    async (f: Format) => {
      const ready = files.current.get(f);
      if (ready) return ready;
      const node = f === "story" ? storyRef.current : postRef.current;
      if (!node) throw new Error("Card not mounted");
      const blob = await renderCard(node, f);
      const file = new File(
        [blob],
        `devtrack-year-in-code-${stats.year}-${f}.png`,
        { type: "image/png" }
      );
      files.current.set(f, file);
      return file;
    },
    [stats.year]
  );

  useEffect(() => {
    files.current.clear();
    const timer = setTimeout(() => {
      prepare("story")
        .then(() => prepare("post"))
        .catch(() => undefined);
    }, 900);
    return () => clearTimeout(timer);
  }, [prepare, avatarUrl, displayName]);

  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = useCallback((next: Notice, ms = 5000) => {
    setNotice(next);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  const saveFile = useCallback(
    async (f: Format) => {
      const file = await prepare(f);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
    [prepare]
  );

  const download = useCallback(async () => {
    setBusy(!files.current.has(format));
    try {
      await saveFile(format);
      flash({ key: "imageSaved" }, 3000);
    } catch {
      flash({ key: "failed" });
    } finally {
      setBusy(false);
    }
  }, [flash, format, saveFile]);

  const copyLink = useCallback(async () => {
    flash({ key: (await copyText(shareUrl)) ? "copied" : "failed" }, 2000);
  }, [flash, shareUrl]);

  /** The phone share sheet with the card attached; false if unavailable. */
  const shareSheet = useCallback(
    async (text?: string) => {
      if (typeof navigator.share !== "function") return false;
      const file = await prepare(format);
      if (!navigator.canShare?.({ files: [file] })) return false;
      try {
        await navigator.share(
          text ? { files: [file], text } : { files: [file] }
        );
      } catch (error) {
        if ((error as Error)?.name !== "AbortError") throw error;
      }
      return true;
    },
    [format, prepare]
  );

  const more = useCallback(async () => {
    setBusy(!files.current.has(format));
    try {
      if (await shareSheet(`${captions.text} ${shareUrl}`)) return;
      await saveFile(format);
      flash({ key: "imageSaved" }, 3000);
    } catch {
      flash({ key: "failed" });
    } finally {
      setBusy(false);
    }
  }, [captions.text, flash, format, saveFile, shareSheet, shareUrl]);

  const shareTo = useCallback(
    async (platform: Platform) => {
      const xText = fitXText(captions.x);
      const caption =
        platform === "x" ? `${xText} ${shareUrl}` : captions[platform];

      if (isPhone()) {
        // Copied first, while the tap still counts: Instagram and some
        // LinkedIn builds take only the image from the share sheet.
        void copyText(caption);
        setBusy(!files.current.has(format));
        try {
          flash({ key: "pick", platform }, 9000);
          // Instagram drops an image that arrives with text on some phones.
          if (
            await shareSheet(platform === "instagram" ? undefined : caption)
          ) {
            return;
          }
        } catch {
          flash({ key: "failed" });
          return;
        } finally {
          setBusy(false);
        }
      }

      // Desktop (or a phone browser without file sharing): the card is
      // downloaded and the post opens with its text, so the card goes in
      // through the post's own photo button. It is also put on the clipboard
      // for X, LinkedIn and WhatsApp, where ⌘V adds it too.
      // Desktop composers only make feed posts, and Instagram crops a feed
      // image taller than 4:5: the square card fits all of them whole.
      const feedFormat: Format = platform === "whatsapp" ? format : "post";
      const ready = files.current.get(feedFormat);
      // Started before the new tab opens: the clipboard needs page focus.
      if (platform === "instagram") {
        void copyText(caption);
      } else if (ready) {
        void copyImage(ready);
      }
      // encodeURIComponent, not URLSearchParams: some composers keep "+" as
      // a literal plus instead of a space.
      const q = (params: Record<string, string>) =>
        Object.entries(params)
          .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
          .join("&");
      const url =
        platform === "x"
          ? `https://x.com/intent/post?${q({ text: xText, url: shareUrl })}`
          : platform === "linkedin"
            ? `https://www.linkedin.com/feed/?${q({ shareActive: "true", text: caption })}`
            : platform === "whatsapp"
              ? `https://web.whatsapp.com/send?${q({ text: caption })}`
              : "https://www.instagram.com/";
      window.open(url, "_blank", "noopener,noreferrer");
      try {
        const file = await prepare(feedFormat);
        await saveFile(feedFormat);
        flash({ key: "upload", platform, file: file.name }, 25000);
      } catch {
        flash({ key: "failed" });
      }
    },
    [captions, flash, format, prepare, saveFile, shareSheet, shareUrl]
  );

  const pasteKey =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
      ? "⌘"
      : "Ctrl";
  const message = !notice
    ? ""
    : notice.key === "pick"
      ? sh(`pick.${notice.platform}`)
      : notice.key === "upload"
        ? sh(`upload.${notice.platform}`, { file: notice.file, key: pasteKey })
        : sh(notice.key);

  return (
    <div className="relative flex min-h-0 w-full flex-1 flex-col items-center gap-3">
      <div
        role="radiogroup"
        aria-label={sh("formatAria")}
        className="flex shrink-0 gap-1 border-2 border-white/20 bg-black/40 p-1"
      >
        {(["story", "post"] as const).map((option) => {
          const Icon = option === "story" ? Smartphone : Square;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={format === option}
              onClick={() => setFormat(option)}
              className={`flex min-h-8 items-center gap-2 px-3 font-pixel [@media(max-height:720px)]:min-h-7 text-[10px] uppercase tracking-[0.14em] transition-colors ${
                format === option
                  ? "bg-[#f2c14e] text-[#05070f]"
                  : "text-white/65 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
              {sh(option)}
              <span
                className={`font-sans text-[10px] normal-case tracking-normal ${
                  format === option ? "text-[#05070f]/70" : "text-white/40"
                }`}
              >
                {option === "story" ? "9:16" : "1:1"}
              </span>
            </button>
          );
        })}
      </div>

      <div
        ref={boxRef}
        className="relative flex min-h-0 w-full flex-1 items-center justify-center"
      >
        <Burst />
        {scale > 0 && (
          <div key={format} className="story-flip">
            <div
              className="share-float relative overflow-hidden border-2 border-black shadow-[6px_6px_0_0_#f2c14e]"
              style={{
                width: size.width * scale,
                height: size.height * scale,
              }}
            >
              <div
                className="absolute left-0 top-0 origin-top-left"
                style={{ transform: `scale(${scale})` }}
                role="img"
                aria-label={t("stories.card.imageAlt", {
                  year: String(stats.year),
                  username: stats.username,
                })}
              >
                <ShareCard
                  stats={stats}
                  helpers={helpers}
                  avatarUrl={avatarUrl}
                  displayName={displayName}
                  format={format}
                />
              </div>
              <span
                aria-hidden="true"
                className="share-shine pointer-events-none absolute inset-0"
              />
            </div>
          </div>
        )}
        <p
          aria-live="polite"
          className={`pointer-events-none absolute inset-x-2 bottom-0 z-10 mx-auto max-w-sm border-2 px-3 py-2 text-center text-[12px] leading-snug shadow-[3px_3px_0_0_#000] transition-opacity ${
            message ? "opacity-100" : "opacity-0"
          } ${
            notice?.key === "failed"
              ? "border-rose-300 bg-[#2a0d14] text-rose-100"
              : "border-emerald-300 bg-[#04170f] text-emerald-100"
          }`}
        >
          {message}
        </p>
      </div>

      {/* Full-size copies the PNGs are drawn from. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0"
        style={{ left: -10000 }}
      >
        <ShareCard
          ref={storyRef}
          stats={stats}
          helpers={helpers}
          avatarUrl={avatarUrl}
          displayName={displayName}
          format="story"
        />
        <ShareCard
          ref={postRef}
          stats={stats}
          helpers={helpers}
          avatarUrl={avatarUrl}
          displayName={displayName}
          format="post"
        />
      </div>

      <div className="grid w-full max-w-sm shrink-0 grid-cols-4 gap-2.5">
        {PLATFORMS.map((platform) => (
          <button
            key={platform.id}
            type="button"
            onClick={() => shareTo(platform.id)}
            disabled={busy}
            aria-label={`${platform.label}: ${sh(`hint.${platform.id}`)}`}
            className="share-btn group flex min-w-0 flex-col items-center text-center outline-none disabled:opacity-60"
          >
            <span className="share-tile relative grid h-[52px] w-full [@media(max-height:720px)]:h-11 place-items-center overflow-hidden border-2 border-white/15 bg-black shadow-[4px_4px_0_0_#000] group-hover:border-white/50 group-focus-visible:border-[#f2c14e]">
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[3px]"
                style={{ background: platform.color }}
              />
              {platform.icon}
            </span>
            <span className="mt-2 block font-pixel text-[8px] uppercase leading-none tracking-[0.06em] text-white">
              {platform.label}
            </span>
            <span className="mt-1 block text-[10px] leading-tight text-white/45 [@media(max-height:720px)]:hidden">
              {sh(`hint.${platform.id}`)}
            </span>
          </button>
        ))}
      </div>

      <div className="grid w-full max-w-sm shrink-0 grid-cols-[1fr_1fr_1fr_auto] gap-2">
        <ActionButton
          onClick={download}
          disabled={busy}
          tone="light"
          icon={<Download size={14} strokeWidth={2.5} aria-hidden="true" />}
          label={busy ? sh("preparing") : sh("download")}
        />
        <ActionButton
          onClick={copyLink}
          tone={notice?.key === "copied" ? "done" : "dark"}
          icon={
            notice?.key === "copied" ? (
              <Check size={14} strokeWidth={3} aria-hidden="true" />
            ) : (
              <Link2 size={14} strokeWidth={2.5} aria-hidden="true" />
            )
          }
          label={notice?.key === "copied" ? sh("copied") : sh("copyLink")}
        />
        <ActionButton
          onClick={more}
          disabled={busy}
          tone="gold"
          icon={<Share2 size={14} strokeWidth={2.5} aria-hidden="true" />}
          label={sh("more")}
        />
        {onReplay && (
          <button
            type="button"
            onClick={onReplay}
            aria-label={sh("replay")}
            title={sh("replay")}
            className="grid min-h-10 w-10 place-items-center border-2 border-white/25 text-white/70 shadow-[3px_3px_0_0_#000] transition-transform hover:border-white hover:text-white active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
          >
            <RotateCcw size={15} strokeWidth={2.5} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

function ActionButton({
  onClick,
  disabled,
  tone,
  icon,
  label,
}: {
  onClick: () => void;
  disabled?: boolean;
  tone: "light" | "dark" | "gold" | "done";
  icon: ReactNode;
  label: string;
}) {
  const tones = {
    light: "border-white bg-white text-[#05070f] hover:bg-white/90",
    dark: "border-white/30 bg-black/30 text-white hover:border-white",
    gold: "border-[#f2c14e] bg-[#f2c14e] text-[#05070f] hover:brightness-110",
    done: "border-emerald-400 bg-emerald-400 text-[#05070f]",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-10 min-w-0 items-center justify-center gap-1.5 border-2 px-1.5 font-pixel text-[8px] uppercase tracking-[0.04em] shadow-[3px_3px_0_0_#000] transition-transform active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:opacity-60 ${tones[tone]}`}
    >
      {/* Narrow phones keep the words and drop the icon. */}
      <span className="shrink-0 [@media(max-width:400px)]:hidden">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

const BURST_COLORS = [GOLD, PINK, "#34d399", "#6ba8ff", "#fb923c"];

/** Pixels that fly out from behind the card once, as it lands. */
function Burst() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-1/2 z-0"
    >
      {Array.from({ length: 18 }, (_, index) => {
        const angle = (index / 18) * Math.PI * 2;
        const distance = 140 + (index % 3) * 36;
        return (
          <span
            key={index}
            className="share-burst absolute block h-2 w-2"
            style={
              {
                background: BURST_COLORS[index % BURST_COLORS.length],
                "--x": `${Math.round(Math.cos(angle) * distance)}px`,
                "--y": `${Math.round(Math.sin(angle) * distance)}px`,
                "--d": `${500 + (index % 4) * 60}ms`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
