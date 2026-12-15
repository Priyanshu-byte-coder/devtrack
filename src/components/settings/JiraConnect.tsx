"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

interface ConnectedJira {
  jira_domain: string;
  email: string;
  project_key: string | null;
}

const inputClass =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]";
const labelClass =
  "block text-sm font-medium text-[var(--card-foreground)] mb-1";
const primaryBtn =
  "px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60";

export default function JiraConnect() {
  const t = useTranslations("settings");
  const [connected, setConnected] = useState<ConnectedJira | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [domain, setDomain] = useState("");
  const [email, setEmail] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [projectKey, setProjectKey] = useState("");
  const [busy, setBusy] = useState(false);

  // The GET route never returns the token, so any failure (including the
  // seeded e2e mocks) just renders the disconnected form.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/integrations/jira/credentials");
        if (!res.ok) return;
        const data = (await res.json()) as {
          credentials?: ConnectedJira[];
        };
        if (!cancelled) setConnected(data.credentials?.[0] ?? null);
      } catch {
        // Stay disconnected.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleConnect() {
    setBusy(true);
    try {
      const res = await fetch("/api/integrations/jira/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jiraDomain: domain.trim(),
          email: email.trim(),
          apiToken,
          projectKey: projectKey.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        toast.error(body.error || t("jiraConnectFailed"));
        return;
      }
      setConnected({
        jira_domain: domain.trim(),
        email: email.trim(),
        project_key: projectKey.trim() || null,
      });
      toast.success(t("jiraConnected"));
    } catch {
      toast.error(t("jiraConnectFailed"));
    } finally {
      // The token lives only in this state until submit; never render it back.
      setApiToken("");
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      const res = await fetch("/api/integrations/jira/credentials", {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("API error");
      setConnected(null);
      setDomain("");
      setEmail("");
      setProjectKey("");
      toast.success(t("jiraDisconnected"));
    } catch {
      toast.error(t("jiraConnectFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="mb-4">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("jiraTitle")}
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("jiraDescription")}
        </p>
      </div>

      {!loaded ? (
        <div
          role="status"
          aria-busy="true"
          className="h-20 rounded-lg skeleton-shimmer"
        />
      ) : connected ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--muted-foreground)]">
            {t("jiraConnectedAs", {
              email: connected.email,
              domain: connected.jira_domain,
            })}
            {connected.project_key
              ? ` · ${t("jiraProjectKey")}: ${connected.project_key}`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            disabled={busy}
            className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors disabled:opacity-60"
          >
            {t("jiraDisconnect")}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label htmlFor="jira-domain" className={labelClass}>
              {t("jiraDomain")}
            </label>
            <input
              id="jira-domain"
              name="jira_domain"
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("jiraDomain")}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="mycompany.atlassian.net"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="jira-email" className={labelClass}>
              {t("jiraEmail")}
            </label>
            <input
              id="jira-email"
              name="jira_email"
              type="email"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("jiraEmail")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="jira-token" className={labelClass}>
              {t("jiraApiToken")}
            </label>
            <input
              id="jira-token"
              name="jira_api_token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("jiraApiToken")}
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="jira-project-key" className={labelClass}>
              {t("jiraProjectKey")}
            </label>
            <input
              id="jira-project-key"
              name="jira_project_key"
              type="text"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("jiraProjectKey")}
              value={projectKey}
              onChange={(e) => setProjectKey(e.target.value)}
              placeholder="PROJ"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {t("jiraProjectKeyHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={busy || !domain.trim() || !email.trim() || !apiToken}
            className={primaryBtn}
          >
            {t("jiraConnect")}
          </button>
        </div>
      )}
    </div>
  );
}
