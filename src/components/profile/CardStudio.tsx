"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Dices, Download, Lock, QrCode } from "lucide-react";
import { toast } from "sonner";
import { borrowBuddy } from "@/components/buddy/flight";
import Link from "@/components/Link";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { downloadImage } from "@/lib/download-image";
import {
  CARD_ACCENTS,
  CARD_SCENES,
  CARD_SIZES,
  CARD_STATS,
  MAX_CARD_STATS,
  cardArtFor,
  defaultCardStats,
  formatCardSpec,
  parseCardSpec,
  type CardAccent,
  type CardShape,
  type CardSpec,
  type CardStat,
} from "@/lib/gamification/card-spec";
import {
  CYAN,
  ShareCard,
  artFor,
  statValue,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import { shareUrl } from "@/lib/gamification/share-text";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import CardFrame from "./CardFrame";
import Choice from "./Choice";
import ShareLinks from "./ShareLinks";

export interface StudioCard {
  /** What the server draws the card from, hidden numbers already gone. */
  card: Extract<ShareCardData, { state: "ranked" | "unranked" }>;
  /** Numbers the member's settings hide. */
  hidden: readonly CardStat[];
  /** On the leaderboard already, waiting for their first rank. */
  counting?: boolean;
}

const STORAGE_KEY = "devtrack:card";
const number = new Intl.NumberFormat("en-US");
const ACCENTS = Object.keys(CARD_ACCENTS) as CardAccent[];
const SHAPES = Object.keys(CARD_SIZES) as CardShape[];

const pickFrom = <T,>(list: readonly T[]): T =>
  list[Math.floor(Math.random() * list.length)];

function saved(): CardSpec | null {
  try {
    return parseCardSpec(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null; // Storage is blocked.
  }
}

/** Outline of a card shape, in its real proportions. */
function ShapeIcon({ shape }: { shape: CardShape }) {
  const { width, height } = CARD_SIZES[shape];
  const w = shape === "story" ? 22 : shape === "square" ? 34 : 62;
  const h = Math.round((w * height) / width);
  return (
    <svg width={w} height={h} aria-hidden="true" className="cs-shape">
      <rect width={w} height={h} />
    </svg>
  );
}

/**
 * Make your own share card: pick a backdrop, a colour, the numbers and a
 * shape. The preview is the same component the server draws the picture with,
 * so choosing costs the server nothing; only a download or a paste does.
 */
export default function CardStudio({
  studio: { card, hidden, counting },
  username,
  profileUrl,
  shareText,
  onOpenQr,
}: {
  studio: StudioCard;
  username: string;
  profileUrl: string;
  shareText: string;
  onOpenQr: () => void;
}) {
  const t = useTranslations("shareStudio");
  const tier = card.state === "ranked" ? card.tier : null;
  // Without a rank there is no trophy, no tier colour and no number to pick.
  const scenes = CARD_SCENES.filter((scene) => tier || scene !== "trophy");
  const accents = ACCENTS.filter((accent) => tier || accent !== "tier");
  const has = (stat: CardStat) =>
    card.state === "ranked" && statValue(card, stat) !== null;
  const standard: CardSpec = {
    size: "wide",
    scene: scenes[0],
    accent: accents[0],
    stats: card.state === "ranked" ? defaultCardStats(has) : ["score"],
  };

  const [spec, setSpec] = useState<CardSpec>(() => {
    const last = saved();
    if (!last) return standard;
    const stats = last.stats.filter(has);
    return {
      size: last.size,
      scene: scenes.includes(last.scene) ? last.scene : standard.scene,
      accent: accents.includes(last.accent) ? last.accent : standard.accent,
      stats: stats.length > 0 ? stats : standard.stats,
    };
  });
  const [downloading, setDownloading] = useState(false);

  // Bit is on the card, and his corner and the back-to-top block are where the
  // choices are: both step aside while the studio fills the screen.
  const studio = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let giveBack: (() => void) | null = null;
    const leave = () => {
      giveBack?.();
      giveBack = null;
      delete document.body.dataset.studio;
    };
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return leave();
        giveBack ??= borrowBuddy();
        document.body.dataset.studio = "";
      },
      { rootMargin: "-50% 0px -50% 0px" }
    );
    watch.observe(studio.current!);
    return () => {
      watch.disconnect();
      leave();
    };
  }, []);
  const { copy, isCopied } = useCopyToClipboard();

  const name = formatCardSpec(spec);
  const plain = name === formatCardSpec(standard);
  useEffect(() => {
    try {
      // The standard card isn't a choice: leave it free to change with us.
      if (plain) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, name);
    } catch {
      // Storage is blocked; the card still works.
    }
  }, [name, plain]);

  // The numbers in the order the server draws them, not the order picked.
  const { size, ...look } = parseCardSpec(name)!;
  const { width, height } = CARD_SIZES[size];
  const color =
    CARD_ACCENTS[spec.accent] ?? (tier ? TIER_STYLE[tier].accent : CYAN);
  const image = `/api/badge/card/${card.login.toLowerCase()}/${name}`;

  // The standard card is what a plain profile link shows already.
  const link = new URL(profileUrl);
  if (!plain) link.searchParams.set("card", name);
  const readmeLink = new URL(profileUrl);
  readmeLink.search =
    "?utm_source=github&utm_medium=readme&utm_campaign=share-card";
  const readme = `[![@${username} on DevTrack](${link.origin}${image})](${readmeLink})`;

  const change = (next: Partial<CardSpec>) => setSpec({ ...spec, ...next });

  const toggle = (stat: CardStat) => {
    if (!spec.stats.includes(stat))
      // A fifth one takes the place of the one picked longest ago.
      change({ stats: [...spec.stats, stat].slice(-MAX_CARD_STATS) });
    else if (spec.stats.length > 1)
      change({ stats: spec.stats.filter((s) => s !== stat) });
  };

  const shuffle = () => {
    // Never the same look twice in a row.
    const looks = scenes
      .flatMap((scene) => accents.map((accent) => ({ scene, accent })))
      .filter((l) => l.scene !== spec.scene && l.accent !== spec.accent);
    change(pickFrom(looks));
  };

  const download = async () => {
    setDownloading(true);
    try {
      await downloadImage(
        // Drawn now: the CDN's copy at `image` can be older than the preview.
        `/api/user/card/${name}`,
        `${username}-devtrack-card${size === "wide" ? "" : `-${size}`}.png`
      );
    } catch {
      toast.error(t("downloadFailed"));
    } finally {
      setDownloading(false);
    }
  };

  const copyText = async (text: string, key: string) => {
    if (!(await copy(text, key))) toast.error(t("copyFailed"));
  };

  return (
    <div ref={studio} className="cs" style={{ "--cs": color } as CSSProperties}>
      <div className="cs-stage" data-shape={size}>
        <div className="cs-screen">
          <CardFrame
            width={width}
            height={height}
            label={t("previewAlt", { username })}
          >
            <ShareCard
              data={card}
              look={look}
              art={`/og/art/${artFor(card, look)}.png`}
              width={width}
              height={height}
            />
          </CardFrame>
          <i key={name} className="cs-flash" aria-hidden="true" />
        </div>
        <div className="cs-go">
          <button
            type="button"
            onClick={download}
            disabled={downloading}
            className="nd-btn"
          >
            <Download size={26} strokeWidth={2.6} aria-hidden="true" />
            {downloading ? t("making") : t("download")}
          </button>
          <button
            type="button"
            onClick={shuffle}
            aria-label={t("shuffle")}
            title={t("shuffle")}
            className="nd-btn nd-btn-alt cs-shuffle"
          >
            <Dices size={30} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="cs-options">
        <h3 className="nd-h3">{t("backdrop")}</h3>
        <Choice
          name={t("backdrop")}
          look="cs-scenes"
          line="var(--cs)"
          value={spec.scene}
          onChange={(scene) => change({ scene })}
          options={scenes.map((scene) => ({
            value: scene,
            label: t(`scenes.${scene}`),
            picture: (
              // eslint-disable-next-line @next/next/no-img-element -- a small static file
              <img
                src={`/og/thumb/${cardArtFor({ scene, accent: spec.accent }, tier)}.webp`}
                alt=""
                width={400}
                height={350}
              />
            ),
          }))}
        />

        <h3 className="nd-h3">{t("color")}</h3>
        <Choice
          name={t("color")}
          look="cs-colors"
          value={spec.accent}
          onChange={(accent) => change({ accent })}
          options={accents.map((accent) => ({
            value: accent,
            label: t(`colors.${accent}`),
            line: CARD_ACCENTS[accent] ?? TIER_STYLE[tier!].accent,
          }))}
        />

        {card.state === "ranked" ? (
          <>
            <h3 className="nd-h3" id="cs-stats">
              {t("stats")}{" "}
              <output>
                {spec.stats.length}/{MAX_CARD_STATS}
              </output>
            </h3>
            <div role="group" aria-labelledby="cs-stats" className="cs-stats">
              {CARD_STATS.filter((s) => has(s) || hidden.includes(s)).map(
                (stat) => (
                  <label key={stat} className="nd-line nd-chip">
                    <input
                      type="checkbox"
                      checked={spec.stats.includes(stat)}
                      disabled={!has(stat)}
                      onChange={() => toggle(stat)}
                      aria-describedby={has(stat) ? undefined : "cs-hidden"}
                      className="sr-only"
                    />
                    <b>
                      {has(stat) ? (
                        number.format(statValue(card, stat)!)
                      ) : (
                        <Lock size={26} aria-hidden="true" />
                      )}
                    </b>
                    <span>{t(`stat.${stat}`)}</span>
                  </label>
                )
              )}
            </div>
            {hidden.length > 0 && (
              <Link
                href="/settings#settings-profile"
                id="cs-hidden"
                className="nd-link"
              >
                {t("hidden")}
              </Link>
            )}
          </>
        ) : counting ? (
          <p>{t("counting")}</p>
        ) : (
          <Link href="/claim" className="nd-link">
            {t("noRank")}
          </Link>
        )}

        <h3 className="nd-h3">{t("size")}</h3>
        <Choice
          name={t("size")}
          look="cs-sizes"
          line="var(--cs)"
          value={size}
          onChange={(shape) => change({ size: shape })}
          options={SHAPES.map((shape) => ({
            value: shape,
            label: t(`sizes.${shape}`),
            picture: <ShapeIcon shape={shape} />,
          }))}
        />
      </div>

      <div className="cs-more">
        <div className="nd-row">
          <button
            type="button"
            onClick={() => copyText(shareUrl(link.toString(), "copy"), "link")}
            className="nd-line nd-chip"
          >
            <CopyFeedback
              copied={isCopied("link")}
              label={t("copyLink")}
              copiedLabel={t("copied")}
              iconClassName="h-5 w-5"
              copiedClassName=""
            />
          </button>
          <button
            type="button"
            onClick={() => copyText(readme, "readme")}
            className="nd-line nd-chip"
          >
            <CopyFeedback
              copied={isCopied("readme")}
              label={t("copyReadme")}
              copiedLabel={t("copied")}
              iconClassName="h-5 w-5"
              copiedClassName=""
            />
          </button>
          <button
            type="button"
            onClick={onOpenQr}
            className="nd-line nd-chip pf-line-purple"
          >
            <QrCode size={20} aria-hidden="true" />
            {t("tabs.qr")}
          </button>
          <ShareLinks
            username={username}
            text={shareText}
            url={link.toString()}
          />
        </div>
        <p>{shareText}</p>
      </div>
    </div>
  );
}
