"use client";

import Link from "@/components/Link";
import { useLocale, useTranslations } from "next-intl";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { SettingRow } from "@/components/settings/SettingsParts";
import type { LinkedAccount } from "@/components/settings/types";

interface ConnectedAccountsSectionProps {
  linkedAccounts: LinkedAccount[];
  accountsLoading: boolean;
  accountsError: string | null;
  removeError: string | null;
  removingAccountId: string | null;
  onRemoveAccount: (githubId: string) => void;
}

/** Connected Accounts: linked GitHub accounts and the link/remove actions. */
export default function ConnectedAccountsSection({
  linkedAccounts,
  accountsLoading,
  accountsError,
  removeError,
  removingAccountId,
  onRemoveAccount,
}: ConnectedAccountsSectionProps) {
  const t = useTranslations("settings");
  const hq = useTranslations("hq.settings.accounts");
  const common = useTranslations("common");
  const locale = useLocale();

  return (
    <Widget
      id="settings-accounts"
      title={t("connectedAccountsTitle")}
      controls={
        <Link
          href="/api/auth/link-github"
          prefetch={false}
          className="nd-btn nd-btn-alt"
        >
          {t("addGitHubAccount")}
        </Link>
      }
    >
      {removeError && <WidgetMessage error>{removeError}</WidgetMessage>}
      {accountsError && <WidgetMessage error>{accountsError}</WidgetMessage>}

      {accountsLoading ? (
        <p role="status">{t("loadingLinkedAccounts")}</p>
      ) : linkedAccounts.length === 0 ? (
        <WidgetMessage>
          {t("noLinkedAccounts")}
          <p className="nd-note mt-2">{t("connectedAccountsDescription")}</p>
        </WidgetMessage>
      ) : (
        <ul>
          {linkedAccounts.map((account) => (
            <li key={account.id}>
              <SettingRow
                title={<b>{account.githubLogin}</b>}
                note={hq("added", {
                  date: new Date(account.addedAt).toLocaleDateString(locale, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }),
                })}
              >
                <button
                  type="button"
                  onClick={() => onRemoveAccount(account.githubId)}
                  aria-label={hq("remove", { login: account.githubLogin })}
                  disabled={removingAccountId === account.githubId}
                  className="nd-line nd-chip"
                  style={{ ["--line" as string]: "var(--c-red)" }}
                >
                  {removingAccountId === account.githubId
                    ? common("removing")
                    : common("remove")}
                </button>
              </SettingRow>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}
