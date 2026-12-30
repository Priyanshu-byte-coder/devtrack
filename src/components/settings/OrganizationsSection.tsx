"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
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
  const t = useTranslations("hq.settings.orgs");

  return (
    <Widget id="settings-organizations" title={t("title")}>
      {loadingOrgs ? (
        <div className="grid gap-3">
          <div className="dash-wait h-14" />
          <div className="dash-wait h-14" />
        </div>
      ) : (
        <>
          {orgAccounts.some((acc) => !acc.hasOrgScope) && (
            <p className="mb-6 bg-[var(--c-gold)] p-5 text-[17px] text-[#05070f]">
              <strong className="!text-[#05070f]">{t("actionRequired")}</strong>{" "}
              {t("scope")}
            </p>
          )}

          {orgAccounts.length === 0 ? (
            <WidgetMessage>{t("none")}</WidgetMessage>
          ) : (
            <>
              <p className="nd-note">{t("note")}</p>
              {orgAccounts.map((acc) => (
                <div key={acc.githubId} className="mt-8">
                  <h3 className="nd-h3">{acc.githubLogin}</h3>
                  {acc.orgs.length === 0 ? (
                    <p className="nd-note mt-3">{t("noneForAccount")}</p>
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
                              aria-label={t("toggle", { org: org.login })}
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
