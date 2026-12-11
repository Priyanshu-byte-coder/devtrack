"use client";

import { useState } from "react";
import type { OpenSourceOwnerSummary } from "@/lib/open-source-contributions";

const INITIAL_VISIBLE = 6;

export function shouldShowOpenSourceWall(
  publicWidgets: readonly string[]
): boolean {
  return publicWidgets.includes("opensource");
}

function formatStars(stars: number): string {
  if (stars >= 1000) {
    return `${Math.round(stars / 1000)}k★`;
  }
  return `${stars}★`;
}

interface OpenSourceLogoWallProps {
  owners: OpenSourceOwnerSummary[];
  hidden?: boolean;
}

export default function OpenSourceLogoWall({
  owners,
  hidden = false,
}: OpenSourceLogoWallProps) {
  const [expanded, setExpanded] = useState(false);

  if (hidden || owners.length === 0) {
    return null;
  }

  const visibleOwners = expanded ? owners : owners.slice(0, INITIAL_VISIBLE);
  const remaining = owners.length - INITIAL_VISIBLE;

  return (
    <section
      aria-label="Open-source contributions"
      className="px-frame bg-[var(--card)] p-6"
    >
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          Merged into {owners.length}{" "}
          {owners.length === 1 ? "organisation" : "organisations"}
        </h2>
        <span className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
          1k★+ public repos
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleOwners.map((item) => (
          <a
            key={item.owner}
            href={`https://github.com/${encodeURIComponent(item.owner)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 border border-[var(--border)] bg-[var(--control)] p-3 transition-colors hover:border-[var(--accent)] hover:bg-[var(--card-muted)]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- external GitHub avatar */}
            <img
              src={item.avatarUrl}
              alt={item.owner}
              width={40}
              height={40}
              className="h-10 w-10 shrink-0 border border-[var(--border)] object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-[var(--card-foreground)]">
                {item.owner}
              </div>
              <div className="truncate text-xs text-[var(--muted-foreground)]">
                {item.totalMergedPrs}{" "}
                {item.totalMergedPrs === 1 ? "PR" : "PRs"} ·{" "}
                {formatStars(item.maxStars)}
              </div>
            </div>
          </a>
        ))}
      </div>

      {!expanded && remaining > 0 && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="border border-[var(--border)] bg-[var(--control)] px-4 py-1.5 text-xs font-medium text-[var(--card-foreground)] transition-colors hover:bg-[var(--card-muted)]"
          >
            +{remaining} more
          </button>
        </div>
      )}
    </section>
  );
}
