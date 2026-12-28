"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

/**
 * Connect a GitLab.com account with a read_api personal access token so
 * GitLab commits appear in the contribution heatmap. The token is sent
 * once to the credentials API, stored encrypted, and never shown again.
 */
export default function GitLabSection() {
  const t = useTranslations("settings");
  const [username, setUsername] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/integrations/gitlab/credentials")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.connected) setUsername(data.username);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function connect() {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/gitlab/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? t("gitlabConnectFailed"));
        return;
      }
      setUsername(data.username);
      setToken("");
    } catch {
      setError(t("gitlabConnectFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/gitlab/credentials", {
        method: "DELETE",
      });
      if (!res.ok) {
        setError(t("gitlabConnectFailed"));
        return;
      }
      setUsername(null);
    } catch {
      setError(t("gitlabConnectFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      id="settings-gitlab"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        {t("gitlabTitle")}
      </h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        {t("gitlabDescription")}
      </p>

      {error && (
        <div className="mt-4 border border-destructive/30 bg-destructive/10 p-3 text-sm text-[var(--error)]">
          {error}
        </div>
      )}

      <div className="mt-6">
        {loading ? (
          <p className="text-sm text-[var(--muted-foreground)]">
            {t("gitlabLoading")}
          </p>
        ) : username ? (
          <div className="flex flex-col gap-3 border border-[var(--border)] bg-[var(--control)] p-4 md:flex-row md:items-center md:justify-between">
            <div className="text-sm font-semibold text-[var(--card-foreground)]">
              {t("gitlabConnectedAs", { username })}
            </div>
            <button
              type="button"
              onClick={disconnect}
              disabled={busy}
              className="px-btn px-btn-sm px-btn-ghost hover:bg-destructive/10 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t("gitlabDisconnect")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 md:flex-row">
            <label className="sr-only" htmlFor="gitlab-token">
              {t("gitlabTokenLabel")}
            </label>
            <input
              id="gitlab-token"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={t("gitlabTokenPlaceholder")}
              className="w-full border border-[var(--border)] bg-[var(--control)] px-3 py-2 text-sm text-[var(--card-foreground)]"
            />
            <button
              type="button"
              onClick={connect}
              disabled={busy || !token.trim()}
              className="px-btn px-btn-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? t("gitlabConnecting") : t("gitlabConnect")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
