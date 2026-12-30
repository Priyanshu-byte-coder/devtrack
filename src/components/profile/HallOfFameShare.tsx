"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import {
  CARD_COLORS,
  CARD_THEMES,
  CLASSIC_THEMES,
  type CardStyle,
  type CardTheme,
} from "@/lib/gamification/hall-of-fame-types";

const STYLES: { value: CardStyle; label: string }[] = [
  { value: "arcade", label: "Arcade" },
  { value: "classic", label: "Classic" },
];

const THEMES: Record<CardStyle, readonly string[]> = {
  arcade: CARD_THEMES,
  classic: CLASSIC_THEMES,
};

/** The theme each style uses when the reader is in light / dark mode. */
const MODE_THEMES: Record<CardStyle, { light: string; dark: string }> = {
  arcade: { light: "daylight", dark: "arcade" },
  classic: { light: "light", dark: "dark" },
};

const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const color = (theme: string) =>
  CARD_COLORS[theme as CardTheme] ?? label(theme);

/** Card query string; defaults (arcade style, its first theme) are left out. */
function cardQuery(user: string, style: CardStyle, theme: string) {
  const parts = [`user=${user}`];
  if (style !== "arcade") parts.push(`style=${style}`);
  if (theme !== THEMES[style][0]) parts.push(`theme=${theme}`);
  return parts.join("&");
}

/**
 * Owner-only: preview the Hall of Fame README card in each style and theme
 * and copy a snippet for it. The <picture> snippet follows the reader's
 * GitHub light or dark mode.
 */
export default function HallOfFameShare({ login }: { login: string }) {
  const [style, setStyle] = useState<CardStyle>("arcade");
  const [theme, setTheme] = useState<string>("arcade");
  const [origin, setOrigin] = useState("");
  const { copy, isCopied } = useCopyToClipboard();

  // Absolute URLs only on the client, so the server HTML can't mismatch.
  useEffect(() => setOrigin(window.location.origin), []);

  const user = encodeURIComponent(login);
  const card = (t: string) =>
    `${origin}/api/badge/hall-of-fame?${cardQuery(user, style, t)}`;
  const profile = `${origin}/u/${user.toLowerCase()}?utm_source=github&utm_medium=readme&utm_campaign=hall-of-fame`;

  const markdown = `[![DevTrack Hall of Fame](${card(theme)})](${profile})`;
  const picture = [
    `<a href="${profile}">`,
    `  <picture>`,
    `    <source media="(prefers-color-scheme: dark)" srcset="${card(MODE_THEMES[style].dark)}">`,
    `    <img alt="DevTrack Hall of Fame" src="${card(MODE_THEMES[style].light)}">`,
    `  </picture>`,
    `</a>`,
  ].join("\n");

  const pickStyle = (next: CardStyle) => {
    setStyle(next);
    setTheme(THEMES[next][0]);
  };

  const onCopy = async (text: string, key: string) => {
    const ok = await copy(text, key);
    if (!ok) toast.error("Couldn't copy. Select the text and copy it by hand.");
  };

  return (
    <div className="pf-embed">
      <h3 className="nd-h3">Show it on your GitHub README</h3>
      <div className="nd-row">
        <Choice
          name="Card style"
          options={STYLES}
          value={style}
          onChange={(v) => pickStyle(v as CardStyle)}
          line="var(--c-purple)"
        />
        <Choice
          name="Card color"
          options={THEMES[style].map((t) => ({ value: t, label: color(t) }))}
          value={theme}
          onChange={setTheme}
          line="var(--c-cyan)"
        />
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element -- live SVG card from our own API */}
      <img
        key={`${style}-${theme}`}
        src={`/api/badge/hall-of-fame?${cardQuery(user, style, theme)}`}
        alt={`Hall of Fame README card, ${label(style)} style, ${color(theme)}`}
        width={800}
        loading="lazy"
      />

      <div className="pf-snippets">
        {[
          {
            key: "markdown",
            label: "Markdown",
            hint: `${label(style)}, ${color(theme)}`,
            text: markdown,
          },
          {
            key: "picture",
            label: "HTML",
            hint: "Follows GitHub light / dark mode",
            text: picture,
          },
        ].map((snippet) => (
          <div key={snippet.key}>
            <div>
              <p>
                <b>{snippet.label}</b> {snippet.hint}
              </p>
              <button
                type="button"
                onClick={() => onCopy(snippet.text, snippet.key)}
                className="nd-line nd-chip"
                aria-label={`Copy ${snippet.label} snippet`}
              >
                {isCopied(snippet.key) ? "Copied" : "Copy"}
              </button>
            </div>
            <pre>{snippet.text}</pre>
          </div>
        ))}
      </div>
    </div>
  );
}

function Choice({
  name,
  options,
  value,
  onChange,
  line,
}: {
  name: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  /** Outline colour of its chips. */
  line: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="pf-choice">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className="nd-line nd-chip"
          style={{ "--line": line } as CSSProperties}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
