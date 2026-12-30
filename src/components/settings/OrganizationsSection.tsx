"use client";

import Image from "next/image";

interface OrganizationsSectionProps {
  orgAccounts: any[];
  orgsConfig: Record<string, boolean>;
  loadingOrgs: boolean;
  orgsLoadFailed: boolean;
  savingOrgs: boolean;
  onToggleOrg: (orgLogin: string, enabled: boolean) => void;
}

/** GitHub Organizations: include or exclude organizations from metrics. */
export default function OrganizationsSection({
  orgAccounts,
  orgsConfig,
  loadingOrgs,
  orgsLoadFailed,
  savingOrgs,
  onToggleOrg,
}: OrganizationsSectionProps) {
  const handleToggleOrg = onToggleOrg;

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
            Choose which organizations to include or exclude from your dashboard
            metrics.
          </p>
        </div>
      </div>

      {loadingOrgs ? (
        <div className="space-y-3">
          <div className="h-10 bg-[var(--card-muted)] animate-pulse" />
          <div className="h-10 bg-[var(--card-muted)] animate-pulse" />
        </div>
      ) : orgsLoadFailed ? (
        <p role="alert">
          Couldn&apos;t load organization settings. Refresh the page to try again.
        </p>
      ) : (
        <div className="space-y-6">
          {orgAccounts.some((acc) => !acc.hasOrgScope) && (
            <div className="border border-warning/30 bg-warning/10 p-4">
              <p className="text-sm text-warning">
                <strong>Action Required:</strong> Organization access is not
                fully authorized. To display private organization contributions,
                please sign out and sign back in to grant organization
                permission (enable the &quot;read:org&quot; scope when
                prompted).
              </p>
            </div>
          )}

          {orgAccounts.length === 0 ? (
            <div className="border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)] text-center">
              No organizations found.
            </div>
          ) : (
            orgAccounts.map((acc) => (
              <div key={acc.githubId} className="space-y-3">
                <h3 className="text-sm font-semibold text-[var(--card-foreground)] border-b border-[var(--border)] pb-2">
                  Organizations ({acc.githubLogin})
                </h3>
                {acc.orgs.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)] py-2">
                    No organization memberships found for this account.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {acc.orgs.map((org: any) => {
                      const isEnabled = orgsConfig[org.login] !== false; // default to true
                      return (
                        <div
                          key={org.id}
                          className="flex items-center justify-between border border-[var(--border)] bg-[var(--control)] p-3"
                        >
                          <div className="flex items-center gap-3">
                            <Image
                              src={org.avatarUrl}
                              alt={org.login}
                              width={32}
                              height={32}
                              className="w-8 h-8"
                              unoptimized
                            />
                            <span className="text-sm font-semibold text-[var(--card-foreground)]">
                              {org.login}
                            </span>
                          </div>
                          <label
                            className={`flex items-center select-none ${savingOrgs ? "cursor-wait opacity-60" : "cursor-pointer"}`}
                          >
                            <span className="sr-only">Toggle {org.login}</span>
                            <div className="relative">
                              <input
                                type="checkbox"
                                name="org_toggle"
                                value={org.login}
                                aria-label={`Toggle ${org.login}`}
                                checked={isEnabled}
                                disabled={savingOrgs}
                                onChange={(e) =>
                                  handleToggleOrg(org.login, e.target.checked)
                                }
                                className="sr-only"
                              />
                              <div
                                className={`block h-6 w-10 rounded-full transition-colors ${
                                  isEnabled
                                    ? "bg-[var(--accent)]"
                                    : "bg-[var(--control)]"
                                }`}
                              />
                              <div
                                className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-[var(--card)] transition-transform ${
                                  isEnabled ? "translate-x-4" : ""
                                }`}
                              />
                            </div>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
