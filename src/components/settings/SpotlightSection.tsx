"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { UserSettings } from "@/hooks/useUserSettings";

interface SpotlightSectionProps {
  settings: UserSettings;
  onUpdateSettings: (updated: UserSettings) => void;
  status: string;
}

export default function SpotlightSection({
  settings,
  onUpdateSettings,
  status,
}: SpotlightSectionProps) {
  const [userRepos, setUserRepos] = useState<string[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearchQuery, setRepoSearchQuery] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (status !== "authenticated") return;
    setLoadingRepos(true);
    fetch("/api/metrics/repos?days=90")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load user repos");
        return r.json();
      })
      .then((d) => {
        const names = (d.repos ?? []).map((r: any) => r.name);
        setUserRepos(names);
      })
      .catch((err) => console.error("Failed to load user repos:", err))
      .finally(() => setLoadingRepos(false));
  }, [status]);

  const handleUpdatePinnedRepos = async (newPins: string[]) => {
    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned_repos: newPins }),
      });
      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
        toast.success("Spotlight repositories updated successfully!");
      } else {
        toast.error("Failed to update spotlight repositories.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Error updating spotlight repositories.");
    } finally {
      setSaving(false);
    }
  };

  const handlePinRepo = async (repoName: string) => {
    const currentPins = settings.pinned_repos || [];
    if (currentPins.includes(repoName)) return;
    if (currentPins.length >= 3) {
      toast.error("Maximum 3 pinned repositories allowed!");
      return;
    }

    const updatedPins = [...currentPins, repoName];
    await handleUpdatePinnedRepos(updatedPins);
  };

  const handleUnpinRepo = async (repoName: string) => {
    const currentPins = settings.pinned_repos || [];
    const updatedPins = currentPins.filter((name) => name !== repoName);
    await handleUpdatePinnedRepos(updatedPins);
  };

  const handleMovePin = async (index: number, direction: "up" | "down") => {
    const currentPins = [...(settings.pinned_repos || [])];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentPins.length) return;

    // Swap elements
    const temp = currentPins[index];
    currentPins[index] = currentPins[targetIndex];
    currentPins[targetIndex] = temp;

    await handleUpdatePinnedRepos(currentPins);
  };

  return (
    <div
      id="settings-spotlight"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        Repository Spotlight 🚀
      </h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)] mb-6">
        Pin up to 3 repositories to showcase on your dashboard and public
        profile.
      </p>

      {/* Currently Pinned */}
      <div className="mb-6">
        <h3 className="text-sm font-semibold text-[var(--card-foreground)] mb-3">
          Pinned Repositories ({(settings.pinned_repos || []).length}/3)
        </h3>
        {(settings.pinned_repos || []).length === 0 ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)] text-center">
            No repositories pinned yet. Use the search below to spotlight your
            best projects!
          </div>
        ) : (
          <div className="space-y-3">
            {(settings.pinned_repos || []).map((repoName, index) => (
              <div
                key={repoName}
                className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--control)] p-4"
              >
                <div className="min-w-0 flex-1 pr-4">
                  <span className="text-sm font-semibold text-[var(--card-foreground)] truncate block">
                    {repoName}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {/* Reorder Buttons */}
                  <button
                    type="button"
                    onClick={() => handleMovePin(index, "up")}
                    disabled={index === 0 || saving}
                    title="Move Up"
                    aria-label={`Move ${repoName} up`}
                    className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--control-hover)] text-[var(--card-foreground)] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMovePin(index, "down")}
                    disabled={
                      index === (settings.pinned_repos || []).length - 1 ||
                      saving
                    }
                    title="Move Down"
                    aria-label={`Move ${repoName} down`}
                    className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--control-hover)] text-[var(--card-foreground)] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    ↓
                  </button>

                  {/* Unpin Button */}
                  <button
                    type="button"
                    onClick={() => handleUnpinRepo(repoName)}
                    disabled={saving}
                    aria-label={`Unpin ${repoName}`}
                    className="ml-2 rounded-lg border border-[var(--destructive-muted-border)] hover:bg-[var(--destructive-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--destructive)] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Unpin
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pin New Repos (Search) */}
      {(settings.pinned_repos || []).length < 3 && (
        <div className="border-t border-border/60 pt-6">
          <h3 className="text-sm font-semibold text-[var(--card-foreground)] mb-3">
            Search & Pin Repositories
          </h3>
          <input
            type="search"
            name="repoSearchQuery"
            autoComplete="off"
            spellCheck={false}
            value={repoSearchQuery}
            onChange={(e) => setRepoSearchQuery(e.target.value)}
            disabled={saving}
            placeholder="Type to search your repositories…"
            aria-label="Search repositories to pin"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] mb-4 disabled:opacity-50 disabled:cursor-not-allowed"
          />

          {loadingRepos ? (
            <div className="text-center py-4 text-xs text-[var(--muted-foreground)]">
              Loading your repositories…
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-2 scrollbar-thin">
              {userRepos
                .filter(
                  (repoName) =>
                    !(settings.pinned_repos || []).includes(repoName) &&
                    repoName
                      .toLowerCase()
                      .includes(repoSearchQuery.toLowerCase())
                )
                .slice(0, 5)
                .map((repoName) => (
                  <div
                    key={repoName}
                    className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-control/40 hover:bg-[var(--control)] px-4 py-2 transition-colors"
                  >
                    <span className="text-xs font-medium text-[var(--card-foreground)] truncate">
                      {repoName}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePinRepo(repoName)}
                      disabled={saving}
                      aria-label={`Pin ${repoName}`}
                      className="rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] px-3 py-1 text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Pin
                    </button>
                  </div>
                ))}
              {userRepos.filter(
                (repoName) =>
                  !(settings.pinned_repos || []).includes(repoName) &&
                  repoName.toLowerCase().includes(repoSearchQuery.toLowerCase())
              ).length === 0 && (
                <div className="text-center py-4 text-xs text-[var(--muted-foreground)]">
                  No repositories available to pin.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
