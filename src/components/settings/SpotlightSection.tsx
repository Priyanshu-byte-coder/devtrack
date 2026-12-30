"use client";

import type { Dispatch, SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp } from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { SettingRow } from "@/components/settings/SettingsParts";
import type { UserSettings } from "@/components/settings/types";

const MAX_PINS = 3;

interface SpotlightSectionProps {
  settings: UserSettings;
  saving: boolean;
  userRepos: string[];
  loadingRepos: boolean;
  repoSearchQuery: string;
  setRepoSearchQuery: Dispatch<SetStateAction<string>>;
  onPinRepo: (repoName: string) => void;
  onUnpinRepo: (repoName: string) => void;
  onMovePin: (index: number, direction: "up" | "down") => void;
}

/** Repository Spotlight: pin, reorder and unpin up to 3 repositories. */
export default function SpotlightSection({
  settings,
  saving,
  userRepos,
  loadingRepos,
  repoSearchQuery,
  setRepoSearchQuery,
  onPinRepo,
  onUnpinRepo,
  onMovePin,
}: SpotlightSectionProps) {
  const t = useTranslations("hq.settings.spotlight");
  const pinned = settings.pinned_repos || [];
  const query = repoSearchQuery.toLowerCase();
  const matches = userRepos
    .filter(
      (repo) => !pinned.includes(repo) && repo.toLowerCase().includes(query)
    )
    .slice(0, 5);

  return (
    <Widget id="settings-spotlight" title={t("title")}>
      <h3 className="nd-h3">
        {t("pinned", { count: pinned.length, max: MAX_PINS })}
      </h3>
      {pinned.length === 0 ? (
        <WidgetMessage>{t("empty")}</WidgetMessage>
      ) : (
        <ol className="mt-2">
          {pinned.map((repoName, index) => (
            <li key={repoName}>
              <SettingRow title={<b>{repoName}</b>}>
                <div className="nd-row">
                  <button
                    type="button"
                    onClick={() => onMovePin(index, "up")}
                    disabled={index === 0 || saving}
                    title={t("moveUp")}
                    aria-label={t("moveUpRepo", { repo: repoName })}
                    className="dash-key nd-line"
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMovePin(index, "down")}
                    disabled={index === pinned.length - 1 || saving}
                    title={t("moveDown")}
                    aria-label={t("moveDownRepo", { repo: repoName })}
                    className="dash-key nd-line"
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUnpinRepo(repoName)}
                    disabled={saving}
                    aria-label={t("unpinRepo", { repo: repoName })}
                    className="nd-line nd-chip"
                    style={{ ["--line" as string]: "var(--c-red)" }}
                  >
                    {t("unpin")}
                  </button>
                </div>
              </SettingRow>
            </li>
          ))}
        </ol>
      )}

      {pinned.length < MAX_PINS && (
        <div className="set-group">
          <h3 className="nd-h3">{t("searchTitle")}</h3>
          <div className="nd-field">
            <input
              type="search"
              name="repoSearchQuery"
              autoComplete="off"
              spellCheck={false}
              value={repoSearchQuery}
              onChange={(e) => setRepoSearchQuery(e.target.value)}
              disabled={saving}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
            />
          </div>

          {loadingRepos ? (
            <p role="status">{t("loading")}</p>
          ) : matches.length === 0 ? (
            <p>{t("none")}</p>
          ) : (
            <ul>
              {matches.map((repoName) => (
                <li key={repoName}>
                  <SettingRow title={repoName}>
                    <button
                      type="button"
                      onClick={() => onPinRepo(repoName)}
                      disabled={saving}
                      aria-label={t("pinRepo", { repo: repoName })}
                      className="nd-line nd-chip"
                    >
                      {t("pin")}
                    </button>
                  </SettingRow>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Widget>
  );
}
