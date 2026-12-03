"use client";

import { useEffect, useState } from "react";
import Link from "@/components/Link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useSession } from "next-auth/react";

interface LinkedAccount {
  id: string;
  githubId: string;
  githubLogin: string;
  addedAt: string;
}

interface AccountsResponse {
  accounts: LinkedAccount[];
}

function formatAddedDate(addedAt: string): string {
  return `Added ${new Date(addedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

export default function AccountsSection() {
  const t = useTranslations("settings");
  const { data: session, status } = useSession();

  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removingAccountId, setRemovingAccountId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (status !== "authenticated" || !session?.githubLogin) {
      return;
    }

    async function loadLinkedAccounts() {
      setAccountsError(null);
      try {
        const res = await fetch("/api/user/github-accounts");
        if (res.status === 403) {
          setAccountsError(
            "GitHub API rate limit reached. Please try again in a few minutes."
          );
          setLinkedAccounts([]);
          return;
        }
        if (!res.ok) {
          setAccountsError(
            "Failed to load linked accounts. Please refresh the page."
          );
          setLinkedAccounts([]);
          return;
        }

        const data = (await res.json()) as AccountsResponse;
        setLinkedAccounts(data.accounts ?? []);
      } catch (error) {
        console.error("Failed to load linked accounts:", error);
        setAccountsError(
          "Failed to load linked accounts. Please refresh the page."
        );
        setLinkedAccounts([]);
      } finally {
        setAccountsLoading(false);
      }
    }

    loadLinkedAccounts();
  }, [session, status]);

  const handleRemoveAccount = async (githubId: string) => {
    setRemoveError(null);
    setRemovingAccountId(githubId);

    try {
      const res = await fetch(`/api/user/github-accounts/${githubId}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setRemoveError(data.error ?? "Failed to remove account");
        return;
      }

      setLinkedAccounts((current) =>
        current.filter((account) => account.githubId !== githubId)
      );
    } catch (error) {
      console.error("Failed to remove account:", error);
      setRemoveError("Failed to remove account");
      toast.error("Failed to remove account");
    } finally {
      setRemovingAccountId(null);
    }
  };

  return (
    <div
      id="settings-accounts"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("connectedAccountsTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("connectedAccountsDescription")}
          </p>
        </div>

        <Link
          href="/api/auth/link-github"
          prefetch={false}
          className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:opacity-90 transition-opacity"
        >
          {t("addGitHubAccount")}
        </Link>
      </div>

      {removeError && (
        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-[var(--error)]">
          {removeError}
        </div>
      )}

      {accountsError && (
        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-[var(--error)]">
          {accountsError}
        </div>
      )}

      <div className="mt-6">
        {accountsLoading ? (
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
            {t("loadingLinkedAccounts")}
          </div>
        ) : linkedAccounts.length === 0 ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--control)] p-4 text-sm text-[var(--muted-foreground)]">
            {t("noLinkedAccounts")}
          </div>
        ) : (
          <div className="space-y-3">
            {linkedAccounts.map((account) => (
              <div
                key={account.id}
                className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--control)] p-4 md:flex-row md:items-center md:justify-between"
              >
                <div>
                  <div className="text-sm font-semibold text-[var(--card-foreground)]">
                    {account.githubLogin}
                  </div>
                  <div className="mt-1 text-sm text-[var(--muted-foreground)]">
                    {formatAddedDate(account.addedAt)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveAccount(account.githubId)}
                  aria-label={`Remove ${account.githubLogin}`}
                  disabled={removingAccountId === account.githubId}
                  className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors hover:bg-destructive/10 hover:text-[var(--error)] disabled:opacity-60"
                >
                  {removingAccountId === account.githubId
                    ? "Removing…"
                    : "Remove"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
