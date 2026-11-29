"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { useSession } from "next-auth/react";

export default function OrganizationsSection() {
  const { status } = useSession();
  const [orgAccounts, setOrgAccounts] = useState<any[]>([]);
  const [orgsConfig, setOrgsConfig] = useState<Record<string, boolean>>({});
  const [loadingOrgs, setLoadingOrgs] = useState(true);

  useEffect(() => {
    if (status !== "authenticated") return;
    async function loadOrgs() {
      try {
        setLoadingOrgs(true);
        const res = await fetch("/api/user/orgs");
        if (res.ok) {
          const data = await res.json();
          setOrgAccounts(data.accounts || []);
          setOrgsConfig(data.config || {});
        }
      } catch (err) {
        console.error("Failed to load organizations:", err);
      } finally {
        setLoadingOrgs(false);
      }
    }
    loadOrgs();
  }, [status]);

  const handleToggleOrg = async (orgLogin: string, enabled: boolean) => {
    const newConfig = { ...orgsConfig, [orgLogin]: enabled };
    setOrgsConfig(newConfig);
    try {
      const res = await fetch("/api/user/orgs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: newConfig }),
      });
      if (res.ok) {
        toast.success(
          `Organization ${orgLogin} sync ${enabled ? "enabled" : "disabled"}.`
        );
      } else {
        toast.error("Failed to update organization sync settings.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Error updating organization settings.");
    }
  };

  return (
    <div
      id="settings-organizations"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between mb-4">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            GitHub Organizations
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Choose which organizations to include or exclude from your stats and
            leaderboard calculations.
          </p>
        </div>
      </div>

      {loadingOrgs ? (
        <div className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
          <svg
            className="animate-spin h-4 w-4"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
          Loading organizations…
        </div>
      ) : orgAccounts.length === 0 ||
        orgAccounts.every((acc) => !acc.orgs || acc.orgs.length === 0) ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)]">
          No organizations found for your connected GitHub accounts.
        </div>
      ) : (
        <div className="space-y-6">
          {orgAccounts.map(
            (acc) =>
              acc.orgs &&
              acc.orgs.length > 0 && (
                <div key={acc.login} className="space-y-3">
                  <h3 className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">
                    Account: {acc.login}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {acc.orgs.map((org: any) => {
                      const isEnabled = orgsConfig[org.login] !== false; // defaults to true
                      return (
                        <div
                          key={org.login}
                          className="flex items-center justify-between p-3 rounded-lg border border-[var(--border)] bg-[var(--control)]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {org.avatar_url && (
                              <Image
                                src={org.avatar_url}
                                alt={org.login}
                                width={32}
                                height={32}
                                className="w-8 h-8 rounded-full border border-[var(--border)] flex-shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <span className="text-sm font-medium text-[var(--card-foreground)] truncate block">
                                {org.login}
                              </span>
                            </div>
                          </div>

                          <label className="flex items-center cursor-pointer select-none ml-2">
                            <span className="sr-only">Toggle {org.login}</span>
                            <div className="relative">
                              <input
                                type="checkbox"
                                checked={isEnabled}
                                aria-label={`Sync ${org.login}`}
                                onChange={(e) =>
                                  handleToggleOrg(org.login, e.target.checked)
                                }
                                className="sr-only"
                              />
                              <div
                                className={`block w-9 h-5 rounded-full transition-colors ${
                                  isEnabled
                                    ? "bg-[var(--accent)]"
                                    : "bg-[var(--card-muted)]"
                                }`}
                              />
                              <div
                                className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                                  isEnabled ? "translate-x-4" : ""
                                }`}
                              />
                            </div>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
          )}
        </div>
      )}
    </div>
  );
}
