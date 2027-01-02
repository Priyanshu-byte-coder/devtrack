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
import { Check, Download, Link2, RotateCcw, Share2 } from "lucide-react";
import type { WrappedStats } from "@/lib/wrapped";
import { shareUrl } from "@/lib/gamification/share-text";
import { languageColor } from "@/lib/language-colors";
import PixelSprite from "@/components/buddy/PixelSprite";
import {
  ContributionGrid,
  personaColor,
  type StoryHelpers,
} from "./WrappedStorySlides";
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

const INK = "#020204";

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

interface CardProps {
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  /** GitHub display name, shown with the @handle when it differs. */
  displayName?: string | null;
  format: Format;
}

/**
 * The card itself, drawn at its real size and exported with html-to-image:
 * the year in huge figures on the colour of the player's class, so two
 * people's cards look different at a glance.
 */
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
  const color = personaColor(stats.personality?.id);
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

  const numbers = [
    {
      label: c("streak"),
      value: c("daysUnit", { days: formatNumber(stats.longestStreak) }),
      color: "#ff7a2b",
    },
    {
      label: c("days"),
      value: formatNumber(stats.activeDays),
      color: "#2fdc6c",
    },
    { label: c("prs"), value: formatNumber(stats.prsMerged), color: "#c98bff" },
  ];
  const facts = [
    ...(topLanguage ? [{ label: c("topLanguage"), value: topLanguage }] : []),
    {
      label: c("peakHour"),
      value: helpers.formatPeakHour(stats.peakCodingHour),
    },
    ...(monthIndex >= 0 && stats.mostProductiveMonth.commits > 0
      ? [{ label: c("bestMonth"), value: helpers.formatMonth(monthIndex) }]
      : []),
    ...(repoShort && !rawRepo.startsWith("No ")
      ? [{ label: c("topRepo"), value: repoShort }]
      : []),
  ];
  const languageMix = stats.topLanguages.slice(0, 4);
  // 53 week columns fill the width: cell plus a 1px gap each.
  const cell = Math.floor(((size.width - 40) / 54 - 1) * 10) / 10;

  return (
    <div
      ref={ref}
      className="wr-card"
      data-format={format}
      style={
        {
          width: size.width,
          height: size.height,
          "--class": color,
        } as CSSProperties
      }
    >
      <div className="wr-card-top">
        <div className="wr-card-who">
          {avatarUrl && !avatarFailed ? (
            // eslint-disable-next-line @next/next/no-img-element -- exported to PNG, must be a plain same-origin <img>
            <img
              src={avatarUrl}
              alt=""
              crossOrigin="anonymous"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="wr-card-bit">
              <PixelSprite frame="idle" scale={2} />
            </span>
          )}
          <p>
            <b
              style={{
                fontSize: (name ?? stats.username).length > 15 ? 19 : 25,
              }}
            >
              {name ?? `@${stats.username}`}
            </b>
            <span>{name ? `@${stats.username}` : c("title")}</span>
          </p>
        </div>
        <p className="wr-card-year">{stats.year}</p>
      </div>

      <div className="wr-card-body">
        {helpers.persona && (
          <div className="wr-card-class">
            <b>
              {stats.personality.icon} {helpers.persona.name}
            </b>
            {story && <span>{helpers.persona.description}</span>}
          </div>
        )}
        <ul className="wr-card-numbers">
          <li>
            <b>{formatNumber(stats.totalCommits)}</b>
            {c("commits")}
          </li>
          {numbers.map((item) => (
            <li key={item.label}>
              <b style={{ color: item.color }}>{item.value}</b>
              {item.label}
            </li>
          ))}
        </ul>
        {stats.dailyLevels && (
          <ContributionGrid
            levels={stats.dailyLevels}
            year={stats.year}
            color={color}
            cell={cell}
          />
        )}
        <dl className="wr-card-facts">
          {/* The square has room for two. */}
          {(story ? facts : facts.slice(0, 2)).map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
        {story && languageMix.length > 0 && (
          <div className="wr-card-mix">
            {languageMix.map((language) => (
              <span
                key={language.name}
                style={{
                  width: `${language.percentage}%`,
                  background: languageColor(language.name),
                }}
              />
            ))}
          </div>
        )}
        <p className="wr-card-foot">
          <PixelSprite frame="jump" scale={2} />
          <b>{c("footer")}</b>
        </p>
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
    color: "#f0439f",
    icon: <InstagramIcon size={26} />,
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    color: "#25d366",
    icon: <WhatsAppIcon size={26} />,
  },
  {
    id: "x",
    label: "X",
    color: "#ffffff",
    icon: <XIcon size={22} />,
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    color: "#3f9bff",
    icon: <LinkedInIcon size={24} />,
  },
];

export default function WrappedShareCard({
  stats,
  helpers,
  avatarUrl,
  pageUrl,
  captions,
  onReplay,
  displayName,
  title,
}: {
  title: string;
  stats: WrappedStats;
  helpers: StoryHelpers;
  avatarUrl: string | null;
  displayName?: string | null;
  /** Untagged: each way of sharing adds its own tags. */
  pageUrl: string;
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
  // Before the first measure (or where layout isn't measured), fall back to a
  // small preview.
  const scale =
    box.width > 0 && box.height > 0
      ? Math.max(
          0,
          Math.min(box.width / size.width, box.height / size.height, 1.25)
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
    flash(
      {
        key: (await copyText(shareUrl(pageUrl, "copy", "wrapped")))
          ? "copied"
          : "failed",
      },
      2000
    );
  }, [flash, pageUrl]);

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
      const link = shareUrl(pageUrl, "native", "wrapped");
      if (await shareSheet(`${captions.text} ${link}`)) return;
      await saveFile(format);
      flash({ key: "imageSaved" }, 3000);
    } catch {
      flash({ key: "failed" });
    } finally {
      setBusy(false);
    }
  }, [captions.text, flash, format, saveFile, shareSheet, pageUrl]);

  const shareTo = useCallback(
    async (platform: Platform) => {
      const xText = fitXText(captions.x);
      const xLink = shareUrl(pageUrl, "x", "wrapped");
      const caption =
        platform === "x" ? `${xText} ${xLink}` : captions[platform];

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
          ? `https://x.com/intent/post?${q({ text: xText, url: xLink })}`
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
    [captions, flash, format, prepare, saveFile, shareSheet, pageUrl]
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
    <div className="wr-final">
      <div ref={boxRef} className="wr-preview">
        {scale > 0 && (
          <div
            key={format}
            className="wr-pop wr-preview-card"
            style={{ width: size.width * scale, height: size.height * scale }}
          >
            <div
              style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}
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
          </div>
        )}
      </div>

      {/* Full-size copies the PNGs are drawn from. */}
      <div aria-hidden="true" className="wr-offscreen">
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

      <div className="wr-share">
        <h2 className="wr-title wr-in">{title}</h2>
        <div
          role="radiogroup"
          aria-label={sh("formatAria")}
          className="wr-formats"
        >
          {(["story", "post"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={format === option}
              onClick={() => setFormat(option)}
              className="nd-line"
            >
              {sh(option)}
              <span>{option === "story" ? "9:16" : "1:1"}</span>
            </button>
          ))}
        </div>
        <div className="wr-places">
          {PLATFORMS.map((platform) => (
            <button
              key={platform.id}
              type="button"
              onClick={() => shareTo(platform.id)}
              disabled={busy}
              aria-label={`${platform.label}: ${sh(`hint.${platform.id}`)}`}
              className="nd-line"
              style={{ "--line": platform.color } as CSSProperties}
            >
              {platform.icon}
              <b>{platform.label}</b>
              <span>{sh(`hint.${platform.id}`)}</span>
            </button>
          ))}
        </div>
        <div className="wr-actions">
          <button
            type="button"
            onClick={download}
            disabled={busy}
            className="nd-btn"
          >
            <Download aria-hidden="true" />
            {busy ? sh("preparing") : sh("download")}
          </button>
          <button
            type="button"
            onClick={copyLink}
            className="nd-btn nd-btn-alt"
          >
            {notice?.key === "copied" ? (
              <Check aria-hidden="true" />
            ) : (
              <Link2 aria-hidden="true" />
            )}
            {notice?.key === "copied" ? sh("copied") : sh("copyLink")}
          </button>
          <button
            type="button"
            onClick={more}
            disabled={busy}
            className="nd-btn nd-btn-alt"
            style={{ "--line": "var(--c-gold)" } as CSSProperties}
          >
            <Share2 aria-hidden="true" />
            {sh("more")}
          </button>
          {onReplay && (
            <button
              type="button"
              onClick={onReplay}
              aria-label={sh("replay")}
              title={sh("replay")}
              className="nd-btn nd-btn-alt wr-replay"
              style={{ "--line": "var(--c-purple)" } as CSSProperties}
            >
              <RotateCcw aria-hidden="true" />
            </button>
          )}
        </div>
        <p
          aria-live="polite"
          className="wr-notice"
          data-error={notice?.key === "failed" || undefined}
        >
          {message}
        </p>
      </div>
    </div>
  );
}
