/**
 * The site's own 1200x630 share card: what X, LinkedIn, Slack, Discord and
 * WhatsApp show for a shared DevTrack link that isn't a profile or a duel
 * (those draw their own). Same frame, header and pixel font as the profile
 * card in lib/gamification/share-card.tsx.
 *
 * Rendered by next/og (Satori): flexbox only, every multi-child element needs
 * display:flex. Pixel text supports A-Z, 0-9 and a little punctuation, so
 * free-form titles (guides) use the default font instead.
 */

import type { ReactNode } from "react";
import {
  ACCENT,
  Backdrop,
  Gem,
  Header,
  LADDER,
  MUTED,
  Pixel,
  SHARE_CARD_SIZE,
  WHITE,
} from "@/lib/gamification/share-card";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";

/** The ladder to climb: one gem per tier, Bronze to Legend. */
function TierLadder() {
  return (
    <div style={{ display: "flex", gap: 30 }}>
      {LADDER.map((tier) => (
        <div
          key={tier}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <Gem
            px={7}
            body={TIER_STYLE[tier].accent}
            shine={TIER_STYLE[tier].gem}
          />
          <Pixel
            text={TIER_STYLE[tier].label.toUpperCase()}
            scale={2}
            color={TIER_STYLE[tier].accent}
          />
        </div>
      ))}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        width: SHARE_CARD_SIZE.width,
        height: SHARE_CARD_SIZE.height,
        display: "flex",
        position: "relative",
        fontFamily: "sans-serif",
      }}
    >
      <Backdrop />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: SHARE_CARD_SIZE.width,
          height: SHARE_CARD_SIZE.height,
          display: "flex",
          flexDirection: "column",
          padding: "56px 72px",
        }}
      >
        <Header />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flexGrow: 1,
            gap: 26,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** The default card: the landing page's promise, for every page without its own. */
export function SiteCard() {
  return (
    <Frame>
      <Pixel text="GITHUB ACTIVITY TRACKER" scale={3} color={MUTED} />
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <Pixel text="TURN YOUR GITHUB" scale={9} color={WHITE} />
        <div style={{ display: "flex", gap: 54 }}>
          <Pixel text="INTO A" scale={9} color={WHITE} />
          <Pixel text="HIGH SCORE." scale={9} color={ACCENT} />
        </div>
      </div>
      <Pixel
        text="STREAKS, XP AND A GLOBAL LEADERBOARD. FREE."
        scale={3}
        color={ACCENT}
      />
      <div style={{ display: "flex", marginTop: 14 }}>
        <TierLadder />
      </div>
    </Frame>
  );
}

/** Year in Code's card: what a shared recap link shows in a feed. */
export function WrappedCard({ year }: { year: number }) {
  return (
    <Frame>
      <Pixel text="DEVTRACK YEAR IN CODE" scale={3} color={MUTED} />
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <Pixel text="GITHUB WRAPPED" scale={10} color={WHITE} />
        <Pixel text={String(year)} scale={16} color={ACCENT} />
      </div>
      <Pixel
        text="COMMITS, STREAKS, LANGUAGES AND MORE. FREE."
        scale={3}
        color={ACCENT}
      />
    </Frame>
  );
}

/**
 * A titled card, e.g. one per guide. The title is in the default font: the
 * pixel font has no lowercase, apostrophes or brackets.
 */
export function TitledCard({
  eyebrow,
  title,
  footer,
}: {
  eyebrow: string;
  title: string;
  footer: string;
}) {
  return (
    <Frame>
      <Pixel text={eyebrow} scale={3} color={MUTED} />
      <div
        style={{
          display: "flex",
          color: WHITE,
          fontSize: 60,
          lineHeight: 1.15,
          maxWidth: 1000,
        }}
      >
        {title}
      </div>
      <Pixel text={footer} scale={3} color={ACCENT} />
    </Frame>
  );
}
