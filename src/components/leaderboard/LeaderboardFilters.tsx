"use client";

import { LEADERBOARD_LANGUAGES } from "@/lib/leaderboard-languages";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import BarMenu from "@/components/leaderboard/BarMenu";
import css from "@/components/leaderboard/board.module.css";
import { useEffect, useRef, useState } from "react";
import { markOpening, openingBoard } from "@/components/leaderboard/BoardBusy";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PUBLIC_CACHE_PARAM } from "@/lib/public-page-cache";

type Period = "week" | "month" | "all";

const STORAGE_KEY = "leaderboard-filters";

/** The page's query, minus the proxy's cache marker (lib/public-page-cache). */
function withoutCacheMarker(current: { toString(): string }) {
  const params = new URLSearchParams(current.toString());
  params.delete(PUBLIC_CACHE_PARAM);
  return params;
}

const languages = LEADERBOARD_LANGUAGES;

const periods: Array<{ label: string; value: Period }> = [
  { label: "This week", value: "week" },
  { label: "This month", value: "month" },
  { label: "All time", value: "all" },
];

function isPeriod(value: string | null): value is Period {
  return value === "week" || value === "month" || value === "all";
}

type StoredFilters = { lang?: string; period?: string };

function readStoredFilters(): StoredFilters | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredFilters) : null;
  } catch {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage blocked: nothing to restore.
    }
    return null;
  }
}

export default function LeaderboardFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // The address changes once the next board is there. Until then this holds
  // what was picked, so the controls answer at once.
  const here = searchParams.toString();
  const [picked, setPicked] = useState<{ query: string; from: string }>();
  // Once it is there it is over: going back must not bring the choice back.
  if (picked && picked.from !== here) setPicked(undefined);
  const shown =
    picked && picked.from === here
      ? new URLSearchParams(picked.query)
      : searchParams;
  const language = shown.get("lang") ?? "";
  const rawPeriod = shown.get("period");
  const period: Period = isPeriod(rawPeriod) ? rawPeriod : "all";

  // The board (World, a place, Places) is picked above the bar, so Clear
  // leaves it alone and resets only these two.
  const hasFilters = shown.has("lang") || shown.has("period");

  // Bring back the last filters once, when the page opens without any.
  // Only then: "All time" and "All languages" are the defaults, so picking
  // them removes the params, and restoring on every change used to put the
  // saved "This week" straight back.
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (searchParams.has("lang") || searchParams.has("period")) return;

    const stored = readStoredFilters();
    if (!stored) return;

    const nextParams = withoutCacheMarker(searchParams);
    if (stored.lang) nextParams.set("lang", stored.lang);
    const storedPeriod = stored.period ?? null;
    if (isPeriod(storedPeriod) && storedPeriod !== "all") {
      nextParams.set("period", storedPeriod);
    }
    const query = nextParams.toString();
    if (!query) return;
    markOpening(`${pathname}?${query}`);
    router.replace(`${pathname}?${query}`, { scroll: false });
  }, [pathname, router, searchParams]);

  /** Remember the choice, including going back to the defaults. */
  function saveFilters(next: { lang: string; period: Period }) {
    try {
      if (!next.lang && next.period === "all") {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Storage blocked: the URL still holds the filters.
    }
  }

  /** Opens the board with these parameters, unless it is the open one. */
  function open(params: URLSearchParams) {
    const query = params.toString();
    const pending = openingBoard();
    const path = pending?.pathname ?? pathname;
    const href = query ? `${path}?${query}` : path;
    setPicked({ query, from: here });
    markOpening(href);
    // Back to the open board while another is on its way still has to go.
    if (pending || query !== withoutCacheMarker(searchParams).toString())
      router.push(href, { scroll: false });
  }

  function updateFilters(next: Partial<{ lang: string; period: Period }>) {
    saveFilters({
      lang: next.lang ?? language,
      period: next.period ?? period,
    });
    // A second choice while the first is still loading keeps the first.
    const params = withoutCacheMarker(
      openingBoard()?.searchParams ?? searchParams
    );
    if (next.lang !== undefined) {
      if (next.lang) params.set("lang", next.lang);
      else params.delete("lang");
    }
    if (next.period !== undefined) {
      if (next.period === "all") params.delete("period");
      else params.set("period", next.period);
    }
    open(params);
  }

  function clearFilters() {
    const params = withoutCacheMarker(
      openingBoard()?.searchParams ?? searchParams
    );
    params.delete("lang");
    params.delete("period");
    saveFilters({ lang: "", period: "all" });
    open(params);
  }

  return (
    <>
      <BarMenu
        caption="Period"
        groupLabel="Time range"
        items={periods.map((item) => ({
          key: item.value,
          label: item.label,
          active: item.value === period,
          onSelect: () => updateFilters({ period: item.value }),
        }))}
      />

      <label className={css.control}>
        <span>Language</span>
        <select
          id="leaderboard-language"
          value={language}
          onChange={(event) => updateFilters({ lang: event.target.value })}
          // The ring shows on the whole control instead.
          className={cn(
            nativeSelectClass,
            "min-w-0 border-0 bg-transparent py-0 pl-0 pr-6 focus-visible:ring-0"
          )}
        >
          <option value="">All languages</option>
          {languages.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>

      {hasFilters && (
        <button type="button" onClick={clearFilters} className={css.clear}>
          Clear
        </button>
      )}
    </>
  );
}
