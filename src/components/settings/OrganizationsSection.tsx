"use client";

import Image from "next/image";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { SettingRow, Toggle } from "@/components/settings/SettingsParts";

interface OrganizationsSectionProps {
  orgAccounts: any[];
  orgsConfig: Record<string, boolean>;
  loadingOrgs: boolean;
  savingOrgs: boolean;
  onToggleOrg: (orgLogin: string, enabled: boolean) => void;
}

/** GitHub Organizations: include or exclude organizations from metrics. */
export default function OrganizationsSection({
  orgAccounts,
  orgsConfig,
  loadingOrgs,
  savingOrgs,
  onToggleOrg,
}: OrganizationsSectionProps) {
  return (
    <Widget id="settings-organizations" title="GitHub Organizations">
      {loadingOrgs ? (
        <div className="grid gap-3">
          <div className="dash-wait h-14" />
          <div className="dash-wait h-14" />
        </div>
      ) : (
        <>
          {orgAccounts.some((acc) => !acc.hasOrgScope) && (
            <p className="mb-6 bg-[var(--c-gold)] p-5 text-[17px] text-[#05070f]">
              <strong className="!text-[#05070f]">Action Required:</strong>{" "}
              Organization access is not fully authorized. To count private
              organization work, sign out, sign in again and allow
              &quot;read:org&quot; when GitHub asks.
            </p>
          )}

          {orgAccounts.length === 0 ? (
            <WidgetMessage>No organizations found.</WidgetMessage>
          ) : (
            <>
              <p className="nd-note">
                Turn one off to leave it out of your dashboard numbers.
              </p>
              {orgAccounts.map((acc) => (
                <div key={acc.githubId} className="mt-8">
                  <h3 className="nd-h3">{acc.githubLogin}</h3>
                  {acc.orgs.length === 0 ? (
                    <p className="nd-note mt-3">
                      This account isn&apos;t in any organizations.
                    </p>
                  ) : (
                    <ul className="mt-2">
                      {acc.orgs.map((org: any) => (
                        <li key={org.id}>
                          <SettingRow
                            title={
                              <span className="flex items-center gap-4">
                                <Image
                                  src={org.avatarUrl}
                                  alt=""
                                  width={40}
                                  height={40}
                                  unoptimized
                                />
                                <b>{org.login}</b>
                              </span>
                            }
                          >
                            <Toggle
                              name="org_toggle"
                              value={org.login}
                              aria-label={`Toggle ${org.login}`}
                              checked={orgsConfig[org.login] !== false}
                              disabled={savingOrgs}
                              onChange={(e) =>
                                onToggleOrg(org.login, e.target.checked)
                              }
                            />
                          </SettingRow>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Widget>
  );
}
