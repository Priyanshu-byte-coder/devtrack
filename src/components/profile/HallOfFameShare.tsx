"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import {
  CARD_THEMES,
  CLASSIC_THEMES,
  type CardStyle,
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
    <div className="mt-6 border-2 border-dashed border-[var(--border)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-pixel text-[10px] uppercase tracking-[0.08em] text-[var(--card-foreground)]">
          Show it on your GitHub README
        </h3>
        <div className="flex flex-wrap gap-3">
          <Choice
            name="Card style"
            options={STYLES}
            value={style}
            onChange={(v) => pickStyle(v as CardStyle)}
          />
          <Choice
            name="Card theme"
            options={THEMES[style].map((t) => ({ value: t, label: label(t) }))}
            value={theme}
            onChange={setTheme}
          />
        </div>
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element -- live SVG card from our own API */}
      <img
        key={`${style}-${theme}`}
        src={`/api/badge/hall-of-fame?${cardQuery(user, style, theme)}`}
        alt={`Hall of Fame README card, ${label(style)} style, ${label(theme)} theme`}
        width={800}
        loading="lazy"
        className="mt-4 block h-auto w-full max-w-[800px]"
      />

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {[
          {
            key: "markdown",
            label: "Markdown",
            hint: `${label(style)}, ${label(theme)}`,
            text: markdown,
          },
          {
            key: "picture",
            label: "HTML",
            hint: "Follows GitHub light / dark mode",
            text: picture,
          },
        ].map((snippet) => (
          <div key={snippet.key} className="min-w-0">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--muted-foreground)]">
                <span className="font-bold text-[var(--card-foreground)]">
                  {snippet.label}
                </span>{" "}
                · {snippet.hint}
              </span>
              <button
                type="button"
                onClick={() => onCopy(snippet.text, snippet.key)}
                className="px-btn px-btn-ghost text-xs"
                aria-label={`Copy ${snippet.label} snippet`}
              >
                {isCopied(snippet.key) ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all border border-[var(--border)] bg-[var(--control)] p-3 font-mono text-xs text-[var(--card-foreground)]">
              {snippet.text}
            </pre>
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
}: {
  name: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            value === option.value
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
              : "border-[var(--border)] bg-[var(--control)] text-[var(--card-foreground)] hover:border-[var(--accent)]"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
