"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Building2, Users } from "lucide-react";
import { useAccount } from "@/components/AccountContext";

interface LinkedAccount {
  githubId: string;
  githubLogin: string;
}

interface AccountOption {
  label: string;
  value: string | null;
}

function GitHubAvatar({ login, size = 22 }: { login: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://avatars.githubusercontent.com/${login}?s=${size * 2}`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0"
      loading="lazy"
    />
  );
}

export default function AccountToggle() {
  const t = useTranslations("hq.accounts");
  const { selectedAccount, setSelectedAccount } = useAccount();
  const { data: session } = useSession();
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [organizations, setOrganizations] = useState<
    Array<{ githubId: string; login: string }>
  >([]);

  // Load linked accounts from the new /api/accounts endpoint
  useEffect(() => {
    if (!session?.githubLogin) return;

    async function loadAccounts() {
      try {
        const response = await fetch("/api/accounts");
        if (!response.ok) {
          setLinkedAccounts([]);
          return;
        }
        const data = await response.json();
        setLinkedAccounts(
          (data.accounts ?? []).map(
            (a: { githubId: string; githubLogin: string }) => ({
              githubId: a.githubId,
              githubLogin: a.githubLogin,
            })
          )
        );
      } catch {
        setLinkedAccounts([]);
      }
    }

    loadAccounts();
  }, [session?.githubLogin]);

  // Load organization accounts
  useEffect(() => {
    if (!session?.githubLogin) return;

    async function loadOrgs() {
      try {
        const response = await fetch("/api/user/orgs");
        if (!response.ok) return;

        const data = await response.json();
        const config = data.config || {};

        const enabledOrgs: Array<{ githubId: string; login: string }> = [];
        (data.accounts || []).forEach((acc: any) => {
          (acc.orgs || []).forEach((org: any) => {
            if (config[org.login] !== false) {
              enabledOrgs.push({ githubId: acc.githubId, login: org.login });
            }
          });
        });
        setOrganizations(enabledOrgs);
      } catch (e) {
        console.error("Failed to load organizations in AccountToggle:", e);
      }
    }

    loadOrgs();
  }, [session?.githubLogin]);

  if (
    !session?.githubLogin ||
    (linkedAccounts.length === 0 && organizations.length === 0)
  ) {
    return null;
  }

  const accountOptions: AccountOption[] = [
    { label: session.githubLogin, value: null },
    ...linkedAccounts.map((a) => ({ label: a.githubLogin, value: a.githubId })),
    ...(linkedAccounts.length > 0
      ? [{ label: t("combined"), value: "combined" }]
      : []),
    ...organizations.map((org) => ({
      label: org.login,
      value: `org:${org.githubId}:${org.login}`,
    })),
  ];

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("select")}>
      {accountOptions.map((option) => {
        const isActive = selectedAccount === option.value;
        const isOrgOption = option.value?.startsWith("org:") ?? false;
        const isCombined = option.value === "combined";
        const showAvatar = !isCombined && !isOrgOption;

        return (
          <button
            key={`${option.label}-${option.value ?? "primary"}`}
            type="button"
            aria-pressed={isActive}
            onClick={() => setSelectedAccount(option.value)}
            className="nd-line nd-chip max-w-[12rem]"
          >
            {showAvatar ? (
              <GitHubAvatar login={option.label} />
            ) : isCombined ? (
              <Users className="h-5 w-5 shrink-0" aria-hidden="true" />
            ) : (
              <Building2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
