"use client";

import type { Dispatch, SetStateAction } from "react";
import { useLocale, useTranslations } from "next-intl";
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

const WIDGETS = [
  "streak",
  "contributions",
  "languages",
  "prs",
  "opensource",
] as const;

const HEATMAPS = [
  "default",
  "colour-blind-friendly",
  "theme",
] as const satisfies readonly HeatmapTheme[];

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
  const t = useTranslations("hq.settings.profile");
  const hq = useTranslations("hq");
  const common = useTranslations("common");
  const locale = useLocale();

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
      title={t("title")}
      controls={
        <Toggle
          name="is_public"
          aria-label={t("toggle")}
          checked={settings.is_public}
          onChange={(e) => onTogglePublic(e.target.checked)}
          disabled={saving}
        >
          {settings.is_public ? t("public") : t("private")}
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
            aria-label={t("url")}
          />
          <button
            type="button"
            onClick={copyShareLink}
            aria-label={t("copyUrl")}
            className="nd-btn nd-btn-cyan"
          >
            <CopyFeedback
              copied={isCopied()}
              label={t("copy")}
              copiedLabel={hq("copied")}
              copiedClassName=""
            />
          </button>
        </div>
        <p className="nd-note">
          {!settings.is_public
            ? t("privateNote")
            : settings.public_since &&
              t("publicSince", {
                date: new Date(settings.public_since).toLocaleDateString(
                  locale,
                  { month: "long", day: "numeric", year: "numeric" }
                ),
              })}{" "}
          <Link href="/guides/github-stats-readme" className="nd-link">
            {common("addBadgesToReadme")}
          </Link>
        </p>
      </div>

      {settings.is_public && (
        <div className="set-group">
          <SettingRow
            title={<h3 className="nd-h3">{t("goalsTitle")}</h3>}
            note={t("goalsNote")}
          >
            <Toggle
              name="show_weekly_goals"
              aria-label={t("goalsToggle")}
              checked={settings.show_weekly_goals ?? false}
              onChange={(e) => saveWeeklyGoals(e.target.checked)}
              disabled={saving}
            />
          </SettingRow>
        </div>
      )}

      {settings.is_public && (
        <div className="set-group">
          <h3 className="nd-h3">{t("widgetsTitle")}</h3>
          <div className="set-checks">
            {WIDGETS.map((key) => (
              <CheckRow
                key={key}
                name="public_widgets"
                value={key}
                label={t(`widgets.${key}.label`)}
                note={t(`widgets.${key}.note`)}
                checked={publicWidgets.includes(key)}
                onChange={(e) => onToggleWidget(key, e.target.checked)}
              />
            ))}
          </div>
          {/* Both are true only for people on the leaderboard: without it, the
              badges have no pull request or review counts to show. */}
          {settings.leaderboard_opt_in && (
            <p className="nd-note">
              {t.rich("widgetsBoard", {
                link: (text) => (
                  <a href="#settings-leaderboard" className="nd-link">
                    {text}
                  </a>
                ),
              })}{" "}
              {t("widgetsBadges")}
            </p>
          )}
          <button
            type="button"
            onClick={onSaveWidgets}
            disabled={savingWidgets}
            className="nd-btn"
          >
            {savingWidgets ? common("saving") : t("widgetsSave")}
          </button>
        </div>
      )}

      <div className="set-group">
        <div className="nd-row justify-between">
          <h3 className="nd-h3">{t("bioTitle")}</h3>
          <button
            type="button"
            onClick={() => setShowBioPreview((value) => !value)}
            aria-expanded={showBioPreview}
            className="nd-line nd-chip"
          >
            {showBioPreview ? t("bioHide") : t("bioShow")}
          </button>
        </div>

        <div className="nd-field">
          <textarea
            id="profile-bio"
            name="bio"
            aria-label={t("bioTitle")}
            value={bioDraft}
            onChange={(e) => {
              setBioDraft(e.target.value);
              setIsDirty(true);
            }}
            maxLength={BIO_LIMIT}
            rows={5}
            placeholder={t("bioPlaceholder")}
          />
        </div>

        {showBioPreview &&
          (bioDraft.trim() ? (
            <MarkdownBio
              bio={bioDraft}
              className="bg-[var(--card)] p-5 !text-[17px]"
            />
          ) : (
            <p className="nd-note">{t("bioEmpty")}</p>
          ))}

        <div className="nd-row justify-between">
          <span
            className="nd-note"
            data-error={bioDraft.length >= BIO_LIMIT - 10 || undefined}
          >
            {t("bioCount", { count: bioDraft.length, limit: BIO_LIMIT })}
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
            {savingBio ? common("saving") : t("bioSave")}
          </button>
        </div>
      </div>

      <div className="set-group">
        <h3 className="nd-h3" id="heatmap-colours">
          {t("heatmapTitle")}
        </h3>
        <div
          role="radiogroup"
          aria-labelledby="heatmap-colours"
          className="set-ramps"
        >
          {HEATMAPS.map((key) => {
            const label = t(`heatmap.${key}`);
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
                  aria-label={t("heatmapOption", { name: label })}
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
              toast.success(t("saved"));
            }}
            className="nd-btn"
          >
            {t("saveChanges")}
          </button>
        </div>
      )}
    </Widget>
  );
}
