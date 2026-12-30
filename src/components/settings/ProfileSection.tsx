"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import Link from "@/components/Link";
import MarkdownBio from "@/components/MarkdownBio";
import Widget from "@/components/dashboard/Widget";
import {
  CheckRow,
  SettingRow,
  Toggle,
} from "@/components/settings/SettingsParts";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import {
  getHeatmapThemeConfig,
  type HeatmapTheme,
} from "@/hooks/useHeatmapTheme";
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

const HEATMAP_OPTIONS: { key: HeatmapTheme; label: string }[] = [
  { key: "default", label: "Default" },
  { key: "colour-blind-friendly", label: "Colour-blind friendly" },
  { key: "theme", label: "Purple" },
];

const BIO_LIMIT = 500;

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
 * bio and heatmap colours.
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

  async function saveWeeklyGoals(value: boolean) {
    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ show_weekly_goals: value }),
      });
      if (res.ok) setSettings(await res.json());
    } catch (error) {
      console.error("Failed to update weekly goals setting:", error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Widget
      id="settings-profile"
      title="Public Profile"
      controls={
        <Toggle
          name="is_public"
          aria-label="Toggle Public Profile"
          checked={settings.is_public}
          onChange={(e) => onTogglePublic(e.target.checked)}
          disabled={saving}
        >
          {settings.is_public ? "Public" : "Private"}
        </Toggle>
      }
    >
      <div className="set-group">
        <div className="nd-field">
          <input
            type="url"
            name="profileUrl"
            autoComplete="off"
            spellCheck={false}
            value={profileUrl}
            readOnly
            aria-label="Public profile URL"
          />
          <button
            type="button"
            onClick={copyShareLink}
            aria-label="Copy public profile URL"
            className="nd-btn nd-btn-cyan"
          >
            <CopyFeedback copied={isCopied()} label="Copy" copiedClassName="" />
          </button>
        </div>
        <p className="nd-note">
          {!settings.is_public
            ? "Nobody can open this link until you make your profile public. "
            : settings.public_since &&
              `Public since ${new Date(
                settings.public_since
              ).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}. `}
          <Link href="/guides/github-stats-readme" className="nd-link">
            {common("addBadgesToReadme")}
          </Link>
        </p>
      </div>

      {settings.is_public && (
        <div className="set-group">
          <SettingRow
            title={<h3 className="nd-h3">Weekly Goal Progress</h3>}
            note="Shows how much of your weekly goals you finished."
          >
            <Toggle
              name="show_weekly_goals"
              aria-label="Toggle weekly goal progress on profile"
              checked={settings.show_weekly_goals ?? false}
              onChange={(e) => saveWeeklyGoals(e.target.checked)}
              disabled={saving}
            />
          </SettingRow>
        </div>
      )}

      {settings.is_public && (
        <div className="set-group">
          <h3 className="nd-h3">Visible Widgets</h3>
          <div className="set-checks">
            {WIDGET_OPTIONS.map(({ key, label, description }) => (
              <CheckRow
                key={key}
                name="public_widgets"
                value={key}
                label={label}
                note={description}
                checked={publicWidgets.includes(key)}
                onChange={(e) => onToggleWidget(key, e.target.checked)}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={onSaveWidgets}
            disabled={savingWidgets}
            className="nd-btn"
          >
            {savingWidgets ? "Saving…" : "Save Widget Settings"}
          </button>
        </div>
      )}

      <div className="set-group">
        <div className="nd-row justify-between">
          <h3 className="nd-h3">Profile Bio</h3>
          <button
            type="button"
            onClick={() => setShowBioPreview((value) => !value)}
            aria-expanded={showBioPreview}
            className="nd-line nd-chip"
          >
            {showBioPreview ? "Hide Preview" : "Show Preview"}
          </button>
        </div>

        <div className="nd-field">
          <textarea
            id="profile-bio"
            name="bio"
            aria-label="Profile Bio"
            value={bioDraft}
            onChange={(e) => {
              setBioDraft(e.target.value);
              setIsDirty(true);
            }}
            maxLength={BIO_LIMIT}
            rows={5}
            placeholder="Write a short bio with **bold**, _italic_, `code`, or links."
          />
        </div>

        {showBioPreview &&
          (bioDraft.trim() ? (
            <MarkdownBio
              bio={bioDraft}
              className="bg-[var(--card)] p-5 !text-[17px]"
            />
          ) : (
            <p className="nd-note">Nothing to preview yet.</p>
          ))}

        <div className="nd-row justify-between">
          <span
            className="nd-note"
            data-error={bioDraft.length >= BIO_LIMIT - 10 || undefined}
          >
            {bioDraft.length}/{BIO_LIMIT} characters
          </span>
          <button
            type="button"
            onClick={onSaveBio}
            disabled={
              savingBio ||
              bioDraft.length > BIO_LIMIT ||
              bioDraft === (settings.bio ?? "")
            }
            className="nd-btn"
          >
            {savingBio ? "Saving…" : "Save Bio"}
          </button>
        </div>
      </div>

      <div className="set-group">
        <h3 className="nd-h3" id="heatmap-colours">
          Heatmap colours
        </h3>
        <div
          role="radiogroup"
          aria-labelledby="heatmap-colours"
          className="set-ramps"
        >
          {HEATMAP_OPTIONS.map(({ key, label }) => {
            const colors = getHeatmapThemeConfig(key);
            return (
              <label
                key={key}
                className="nd-line"
                style={{ ["--line" as string]: colors.accent }}
              >
                <input
                  type="radio"
                  name="heatmap-theme"
                  value={key}
                  aria-label={`${label} heatmap colour scheme`}
                  checked={theme === key}
                  onChange={() => {
                    setTheme(key);
                    setIsDirty(true);
                  }}
                  className="sr-only"
                />
                {label}
                <span aria-hidden="true">
                  {[
                    colors.levelOne,
                    colors.levelTwo,
                    colors.levelThree,
                    colors.levelFour,
                  ].map((color) => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {isDirty && (
        <div className="set-group">
          {/* Everything above saves on its own; this only confirms it. */}
          <button
            type="button"
            onClick={() => {
              setIsDirty(false);
              toast.success("Settings saved successfully!");
            }}
            className="nd-btn"
          >
            Save Changes
          </button>
        </div>
      )}
    </Widget>
  );
}
