"use client";

import Link from "@/components/Link";
import { clearUserStorage } from "@/components/user-storage";
import {
  ExternalLink,
  LogOut,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

/** Your avatar, with your public card, settings and sign out under it. */
export default function AccountMenu({
  publicLogin,
}: {
  publicLogin: string | null;
}) {
  const t = useTranslations("navigation");
  const { data: session } = useSession();
  const menu = useRef<HTMLDetailsElement>(null);
  const login = session?.githubLogin;
  const image =
    session?.user?.image ||
    (login && `https://avatars.githubusercontent.com/${login}?s=96`);

  useEffect(() => {
    const close = (event: Event) => {
      const details = menu.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        details.querySelector("summary")?.focus();
      } else if (details.contains(event.target as Node)) return;
      details.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details ref={menu} className="relative">
      <summary
        className="nd-line dash-key ![--line:#2fdc6c]"
        aria-label={t("accountMenu.aria")}
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" />
        ) : (
          <UserRound aria-hidden="true" />
        )}
      </summary>
      <div className="nd-panel dash-menu-list ![--line:#2fdc6c]">
        <p>
          <b>{session?.user?.name || login || t("accountMenu.defaultName")}</b>
        </p>
        {publicLogin && (
          <Link href={`/u/${publicLogin.toLowerCase()}`}>
            <ExternalLink aria-hidden="true" />
            {t("accountMenu.publicProfile")}
          </Link>
        )}
        <Link href="/dashboard/settings">
          <Settings aria-hidden="true" />
          {t("settings")}
        </Link>
        {session?.isAdmin && (
          <Link href="/admin">
            <ShieldCheck aria-hidden="true" />
            {t("accountMenu.admin")}
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            clearUserStorage();
            void signOut({ callbackUrl: "/" });
          }}
        >
          <LogOut aria-hidden="true" />
          {t("accountMenu.signOut")}
        </button>
      </div>
    </details>
  );
}
