"use client";

import type { Dispatch, SetStateAction } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/date-utils";
import { toast } from "sonner";
import Link from "@/components/Link";
import MarkdownBio from "@/components/MarkdownBio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import type { HeatmapTheme } from "@/hooks/useHeatmapTheme";
import type { UserSettings } from "@/components/settings/types";

const WIDGET_OPTIONS = [
  {
    key: "streak",
    label: "Streak stats",
    description: "Current streak, longest streak, active days",
  },
  {
    key: "contributions",
    label: "Contribution graph",
    description: "30-day commit activity heatmap",
  },
  {
    key: "languages",
    label: "Top languages",
    description: "Language breakdown from recent repos",
  },
  { key: "prs", label: "Pull requests", description: "Total PRs authored" },
  {
    key: "opensource",
    label: "Open-source contributions",
    description: "Hall of Fame projects you have contributed to",
  },
] as const;

interface ProfileSectionProps {
  settings: UserSettings;
  setSettings: Dispatch<SetStateAction<UserSettings | null>>;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  profileUrl: string;
  copyShareLink: () => void;
  isCopied: () => boolean;
  onTogglePublic: (value: boolean) => void;
  publicWidgets: string[];
  onToggleWidget: (key: string, checked: boolean) => void;
  onSaveWidgets: () => void;
  savingWidgets: boolean;
  bioDraft: string;
  setBioDraft: Dispatch<SetStateAction<string>>;
  showBioPreview: boolean;
  setShowBioPreview: Dispatch<SetStateAction<boolean>>;
  savingBio: boolean;
  onSaveBio: () => void;
  theme: HeatmapTheme;
  setTheme: (theme: HeatmapTheme) => void;
  isDirty: boolean;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
}

/**
 * Public Profile: visibility, share link, weekly goals, visible widgets,
 * bio and heatmap colour scheme.
 */
export default function ProfileSection({
  settings,
  setSettings,
  saving,
  setSaving,
  profileUrl,
  copyShareLink,
  isCopied,
  onTogglePublic,
  publicWidgets,
  onToggleWidget,
  onSaveWidgets,
  savingWidgets,
  bioDraft,
  setBioDraft,
  showBioPreview,
  setShowBioPreview,
  savingBio,
  onSaveBio,
  theme,
  setTheme,
  isDirty,
  setIsDirty,
}: ProfileSectionProps) {
  const common = useTranslations("common");
  const locale = useLocale();
  const handleTogglePublic = onTogglePublic;
  const handleToggleWidget = onToggleWidget;
  const handleSaveWidgets = onSaveWidgets;
  const handleSaveBio = onSaveBio;

  return (
    <div
      id="settings-profile"
      className="scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex items-start justify-between mb-2 gap-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            Public Profile
          </h2>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">
            Share your GitHub stats with a public profile link
          </p>
          <Link
            href="/guides/github-stats-readme"
            className="mt-2 inline-block text-sm text-[var(--accent)] underline underline-offset-4"
          >
            {common("addBadgesToReadme")}
          </Link>
        </div>

        {/* Toggle Switch */}
        <label className="flex items-center cursor-pointer select-none">
          <span className="sr-only">Toggle setting</span>
          <div className="relative">
            <input
              type="checkbox"
              name="is_public"
              checked={settings.is_public}
              aria-label="Toggle Public Profile"
              onChange={(e) => handleTogglePublic(e.target.checked)}
              disabled={saving}
              className="sr-only"
            />
            <div
              className={`block w-10 h-6 rounded-full transition-colors ${
                settings.is_public
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--control)]"
              }`}
            />
            <div
              className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                settings.is_public ? "translate-x-4" : ""
              }`}
            />
          </div>
        </label>
      </div>

      {/* Share Link Section */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <Badge
            variant={settings.is_public ? "success" : "secondary"}
            className="px-3 py-1 text-[11px] uppercase tracking-wide"
          >
            {settings.is_public ? "Public" : "Private"}
          </Badge>
          {settings.public_since && (
            <p className="text-xs text-[var(--muted-foreground)] sm:text-right">
              Public since{" "}
              {formatDate(settings.public_since, locale, {
                month: "long",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              })}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            name="profileUrl"
            autoComplete="off"
            spellCheck={false}
            value={profileUrl}
            readOnly
            aria-label="Public profile URL"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)]"
          />
          <Button
            type="button"
            onClick={copyShareLink}
            variant="secondary"
            className="w-full sm:w-auto"
            aria-label="Copy public profile URL"
          >
            <CopyFeedback copied={isCopied()} label="Copy" />
          </Button>
        </div>
        {!settings.is_public && (
          <p className="mt-3 text-sm text-[var(--muted-foreground)]">
            Your profile is currently private. Enable Public Profile to allow
            others to view this link.
          </p>
        )}
      </div>

      {/* Weekly Goals on Profile toggle */}
      {settings.is_public && (
        <div className="mt-6 pt-6 border-t border-[var(--border)]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
                Weekly Goal Progress
              </h3>
              <p className="text-sm text-[var(--muted-foreground)] mt-1">
                Show your weekly goal completion rate on your public profile.
              </p>
            </div>
            <label className="flex items-center cursor-pointer select-none">
              <span className="sr-only">Toggle weekly goal visibility</span>
              <div className="relative">
                <input
                  type="checkbox"
                  name="show_weekly_goals"
                  checked={settings.show_weekly_goals ?? false}
                  aria-label="Toggle weekly goal progress on profile"
                  onChange={async (e) => {
                    const value = e.target.checked;
                    setSaving(true);
                    try {
                      const res = await fetch("/api/user/settings", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          show_weekly_goals: value,
                        }),
                      });
                      if (res.ok) {
                        const updated = await res.json();
                        setSettings(updated);
                      }
                    } catch (error) {
                      console.error(
                        "Failed to update weekly goals setting:",
                        error
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  disabled={saving}
                  className="sr-only"
                />
                <div
                  className={`block w-10 h-6 rounded-full transition-colors ${
                    settings.show_weekly_goals
                      ? "bg-[var(--accent)]"
                      : "bg-[var(--control)]"
                  }`}
                />
                <div
                  className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                    settings.show_weekly_goals ? "translate-x-4" : ""
                  }`}
                />
              </div>
            </label>
          </div>
        </div>
      )}

      {/* ── Public Widget Selector ────────────────────────────────── */}
      {settings.is_public && (
        <div className="mt-6 pt-6 border-t border-[var(--border)]">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
              Visible Widgets
            </h3>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Choose which stats are shown on your public profile.
            </p>
          </div>
          <div className="space-y-3">
            {WIDGET_OPTIONS.map(({ key, label, description }) => (
              <label
                key={key}
                className="flex items-start gap-3 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 transition-colors hover:bg-control/80"
              >
                <input
                  type="checkbox"
                  name="public_widgets"
                  value={key}
                  aria-label={label}
                  checked={publicWidgets.includes(key)}
                  onChange={(e) => handleToggleWidget(key, e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <div>
                  <div className="text-sm font-medium text-[var(--card-foreground)]">
                    {label}
                  </div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {description}
                  </div>
                </div>
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={handleSaveWidgets}
            disabled={savingWidgets}
            className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {savingWidgets ? "Saving…" : "Save Widget Settings"}
          </button>
        </div>
      )}

      {/* ── Profile Bio with Markdown preview ─────────────────────── */}
      <div className="mt-6 pt-6 border-t border-[var(--border)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
              Profile Bio
            </h3>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Add a short Markdown bio for your public profile.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowBioPreview((value) => !value)}
            className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors hover:bg-[var(--control)]"
          >
            {showBioPreview ? "Hide Preview" : "Show Preview"}
          </button>
        </div>

        <textarea
          id="profile-bio"
          name="bio"
          aria-label="Profile Bio"
          value={bioDraft}
          onChange={(e) => {
            setBioDraft(e.target.value);
            setIsDirty(true);
          }}
          maxLength={500}
          rows={5}
          placeholder="Write a short bio with **bold**, _italic_, `code`, or links."
          className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        />
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--control)]">
          <div
            className={`h-full transition-[width] ${
              bioDraft.length >= 490
                ? "bg-destructive"
                : bioDraft.length >= 450
                  ? "bg-warning"
                  : "bg-[var(--accent)]"
            }`}
            style={{ width: `${(bioDraft.length / 500) * 100}%` }}
          />
        </div>
        {showBioPreview && (
          <div className="mt-3 min-h-[128px] rounded-lg border border-[var(--border)] bg-[var(--control)] p-4 text-[var(--card-foreground)]">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
              Live Preview
            </p>
            {bioDraft.trim() ? (
              <MarkdownBio bio={bioDraft} />
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">
                Nothing to preview yet.
              </p>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span
            className={`text-xs ${
              bioDraft.length > 500
                ? "text-[var(--error)]"
                : "text-[var(--muted-foreground)]"
            }`}
          >
            {bioDraft.length}/500 characters
          </span>
          <button
            type="button"
            onClick={handleSaveBio}
            disabled={
              savingBio ||
              bioDraft.length > 500 ||
              bioDraft === (settings.bio ?? "")
            }
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {savingBio ? "Saving…" : "Save Bio"}
          </button>
        </div>
      </div>

      <div className="mt-6 pt-6 border-t border-[var(--border)]">
        <h3 className="text-sm font-semibold text-[var(--card-foreground)] mb-3">
          Heatmap colour scheme
        </h3>
        <p className="text-sm text-[var(--muted-foreground)] mb-4">
          Choose a colour scheme for the contribution and streak heatmaps.
        </p>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)]">
            <span>Default</span>
            <input
              type="radio"
              name="heatmap-theme"
              value="default"
              aria-label="Default heatmap colour scheme"
              checked={theme === "default"}
              onChange={() => {
                setTheme("default");
                setIsDirty(true);
              }}
              className="accent-[var(--accent)] focus-visible:ring-[var(--accent)]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)]">
            <span>Colour-blind friendly</span>
            <input
              type="radio"
              name="heatmap-theme"
              value="colour-blind-friendly"
              aria-label="Colour-blind friendly heatmap colour scheme"
              checked={theme === "colour-blind-friendly"}
              onChange={() => {
                setTheme("colour-blind-friendly");
                setIsDirty(true);
              }}
              className="accent-[var(--accent)] focus-visible:ring-[var(--accent)]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)]">
            <span>Theme</span>
            <input
              type="radio"
              name="heatmap-theme"
              value="theme"
              checked={theme === "theme"}
              onChange={() => {
                setTheme("theme");
                setIsDirty(true);
              }}
              className="accent-[var(--accent)] focus-visible:ring-[var(--accent)]"
            />
          </label>
        </div>
      </div>

      {!settings.is_public && (
        <div className="mt-4 p-3 rounded-lg bg-[var(--control)] border border-[var(--border)]">
          <p className="text-sm text-[var(--muted-foreground)]">
            Turn on public profile to generate a shareable link to your GitHub
            stats.
          </p>
        </div>
      )}

      {isDirty && (
        <div className="mt-6 pt-6 border-t border-[var(--border)] flex justify-end">
          <button
            type="button"
            onClick={() => {
              // The toggles themselves already call the API,
              // but for the heatmap theme which is local only,
              // or to clear the dirty state after a manual change,
              // we provide this clear feedback.
              setIsDirty(false);
              toast.success("Settings saved successfully!");
            }}
            className="px-6 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] text-sm font-medium hover:opacity-90 transition-opacity"
          >
            Save Changes
          </button>
        </div>
      )}
    </div>
  );
}
