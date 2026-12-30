"use client";

import type { Dispatch, SetStateAction } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { SettingRow } from "@/components/settings/SettingsParts";
import type { UserSettings } from "@/components/settings/types";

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
  const pinned = settings.pinned_repos || [];
  const query = repoSearchQuery.toLowerCase();
  const matches = userRepos
    .filter(
      (repo) => !pinned.includes(repo) && repo.toLowerCase().includes(query)
    )
    .slice(0, 5);

  return (
    <Widget id="settings-spotlight" title="Repository Spotlight">
      <h3 className="nd-h3">Pinned Repositories ({pinned.length}/3)</h3>
      {pinned.length === 0 ? (
        <WidgetMessage>
          Pin your best projects to your dashboard and public profile.
        </WidgetMessage>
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
                    title="Move Up"
                    aria-label={`Move ${repoName} up`}
                    className="dash-key nd-line"
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMovePin(index, "down")}
                    disabled={index === pinned.length - 1 || saving}
                    title="Move Down"
                    aria-label={`Move ${repoName} down`}
                    className="dash-key nd-line"
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUnpinRepo(repoName)}
                    disabled={saving}
                    aria-label={`Unpin ${repoName}`}
                    className="nd-line nd-chip"
                    style={{ ["--line" as string]: "var(--c-red)" }}
                  >
                    Unpin
                  </button>
                </div>
              </SettingRow>
            </li>
          ))}
        </ol>
      )}

      {pinned.length < 3 && (
        <div className="set-group">
          <h3 className="nd-h3">Search & Pin Repositories</h3>
          <div className="nd-field">
            <input
              type="search"
              name="repoSearchQuery"
              autoComplete="off"
              spellCheck={false}
              value={repoSearchQuery}
              onChange={(e) => setRepoSearchQuery(e.target.value)}
              disabled={saving}
              placeholder="Type a repository name"
              aria-label="Search repositories to pin"
            />
          </div>

          {loadingRepos ? (
            <p role="status">Loading your repositories…</p>
          ) : matches.length === 0 ? (
            <p>No repositories available to pin.</p>
          ) : (
            <ul>
              {matches.map((repoName) => (
                <li key={repoName}>
                  <SettingRow title={repoName}>
                    <button
                      type="button"
                      onClick={() => onPinRepo(repoName)}
                      disabled={saving}
                      aria-label={`Pin ${repoName}`}
                      className="nd-line nd-chip"
                    >
                      Pin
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
