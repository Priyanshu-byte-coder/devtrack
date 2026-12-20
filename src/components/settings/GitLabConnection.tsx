"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";

interface GitLabStatus {
  connected: boolean;
  username?: string;
}

// Opens GitLab's token form with the name and the only scope DevTrack needs.
const CREATE_TOKEN_URL =
  "https://gitlab.com/-/user_settings/personal_access_tokens?name=DevTrack&scopes=read_api";

// Same field and label styles as the other arcade forms (MilestonePlanner).
const fieldClass =
  "w-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]";
const labelClass = "mb-1 block text-xs text-[var(--muted-foreground)]";

/** Settings section to connect a GitLab.com account with a personal access token. */
export default function GitLabConnection() {
  const t = useTranslations("settings.gitlab");
  const tokenInputId = useId();
  const [status, setStatus] = useState<GitLabStatus | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/integrations/gitlab")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<GitLabStatus>;
      })
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) setError(t("loadFailed"));
      });
    return () => {
      active = false;
    };
  }, [t]);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/gitlab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        setError(res.status === 400 ? t("invalidToken") : t("saveFailed"));
        return;
      }
      setStatus((await res.json()) as GitLabStatus);
      setToken("");
    } catch {
      setError(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/gitlab", { method: "DELETE" });
      if (!res.ok) {
        setError(t("removeFailed"));
        return;
      }
      setStatus({ connected: false });
    } catch {
      setError(t("removeFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        {t("description")}
      </p>

      {error && (
        <p role="alert" className="mt-4 text-sm text-[var(--destructive)]">
          {error}
        </p>
      )}

      <div className="mt-6">
        {status === null ? (
          !error && (
            <p className="text-sm text-[var(--muted-foreground)]">
              {t("loading")}
            </p>
          )
        ) : status.connected ? (
          <div className="flex flex-col gap-3 border border-[var(--border)] bg-[var(--control)] p-4 md:flex-row md:items-center md:justify-between">
            <p className="text-sm font-semibold text-[var(--card-foreground)]">
              {t("connectedAs", { username: status.username ?? "" })}
            </p>
            <button
              type="button"
              onClick={disconnect}
              disabled={busy}
              className="px-btn px-btn-sm px-btn-ghost self-start disabled:cursor-not-allowed disabled:opacity-60 md:self-auto"
            >
              {busy ? t("disconnecting") : t("disconnect")}
            </button>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void connect();
            }}
          >
            <label htmlFor={tokenInputId} className={labelClass}>
              {t("tokenLabel")}
            </label>
            <input
              id={tokenInputId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              className={fieldClass}
            />
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              {t("tokenHelp")}{" "}
              <a
                href={CREATE_TOKEN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                {t("createToken")}
              </a>
            </p>
            <button
              type="submit"
              disabled={busy || token.trim() === ""}
              className="px-btn px-btn-sm mt-3 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? t("connecting") : t("connect")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
